import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';

import {
  getInlineBackfillCollector,
  isBypassInline,
  notifyInlineRead,
  type InlineBackfillCommit,
} from '../../../internal/inline-metadata.js';
import type { ObjectStorage, ObjectStorageGetOptions } from '../index.js';

export const GOOGLE_DRIVE_ROOT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isValidGoogleDriveRootId(value: string): boolean {
  return GOOGLE_DRIVE_ROOT_ID_PATTERN.test(value);
}

export interface GoogleDriveTokenProvider {
  getAccessToken(options?: { readonly forceRefresh?: boolean }): Promise<string>;
}

export class GoogleAuthRevokedError extends Error {
  readonly status = 401;

  constructor(message = 'Google Drive authorization expired or revoked') {
    super(message);
    this.name = 'GoogleAuthRevokedError';
  }
}

export class GoogleDriveQuotaExceededError extends Error {
  readonly status = 403;

  constructor(message = 'Google Drive storage quota exceeded') {
    super(message);
    this.name = 'GoogleDriveQuotaExceededError';
  }
}

export type GoogleDriveAbortSignalSource = AbortSignal | (() => AbortSignal | undefined);

export interface GoogleDriveClientOptions {
  readonly fetch?: typeof fetch;
  readonly apiOrigin?: string;
  readonly signal?: GoogleDriveAbortSignalSource;
  readonly createError?: {
    readonly authRevoked?: () => Error;
    readonly quotaExceeded?: () => Error;
  };
}

export interface GoogleDriveObjectStorageOptions extends GoogleDriveClientOptions {
  readonly rootId: string;
  readonly tokenProvider: GoogleDriveTokenProvider;
}

export interface GoogleDriveAppDataFile {
  readonly id: string;
  readonly name: string;
  readonly modifiedTime?: string;
  readonly appProperties?: Record<string, string>;
}

const DEFAULT_API_ORIGIN = 'https://www.googleapis.com';
const MAX_READ_CONCURRENCY = 8;
const MAX_WRITE_CONCURRENCY = 3;
const WRITE_MIN_INTERVAL_MS = 120;
const MAX_RETRIES = 5;
const BASE_BACKOFF_MS = 400;
const MAX_NAME_BATCH = 20;
const MAX_DIR_BATCH = 16;
const MAX_BATCH_QUERY_LENGTH = 2500;
const DEFAULT_LIST_FIELDS = 'nextPageToken,files(id,name,modifiedTime,appProperties)';
const ID_NAME_LIST_FIELDS = 'nextPageToken,files(id,name)';
const INLINE_LIST_FIELDS = 'nextPageToken,files(id,name,modifiedTime,appProperties)';
const MAX_INLINE_BYTES = 84;
const INLINE_METADATA_NAMES = new Set([
  'library.json',
  'library-generation.enc',
  'replica-generation.enc',
]);

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function decodeBase64(value: string): Uint8Array | undefined {
  if (!value || value.length > 120 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return undefined;
  try {
    const binary = atob(value);
    if (binary.length === 0 || binary.length > MAX_INLINE_BYTES) return undefined;
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return undefined;
  }
}

function isInlineMetadataFile(fileName: string): boolean {
  return INLINE_METADATA_NAMES.has(fileName);
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let i = 0; i < left.byteLength; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

const RATE_LIMIT_REASONS = new Set([
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'sharingRateLimitExceeded',
  'backendError',
  'internalError',
]);

const driveFileListSchema = z.object({
  nextPageToken: z.string().optional(),
  files: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        modifiedTime: z.string().optional(),
        appProperties: z.record(z.string(), z.string()).optional(),
      }),
    )
    .default([]),
});

const driveCreatedFileSchema = z.object({
  id: z.string().min(1),
});

function resolveSignal(source?: GoogleDriveAbortSignalSource): AbortSignal | undefined {
  return typeof source === 'function' ? source() : source;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    throwIfAborted(signal);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('The operation was aborted.', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function abortable<T>(task: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return task;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

function abortError(signal?: AbortSignal): unknown {
  return signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

function scheduleBatchTurn(flush: () => void): void {
  // 优先用短生命周期 MessageChannel 聚合同一事件轮次内连续到达的 IndexedDB 回调，且不受假时钟影响。
  if (typeof MessageChannel === 'function') {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      channel.port2.close();
      flush();
    };
    channel.port2.postMessage(undefined);
    return;
  }
  queueMicrotask(flush);
}

class SharedRequest<T> {
  readonly controller = new AbortController();
  private readonly promise: Promise<T>;
  private resolveDeferred!: (value: T) => void;
  private rejectDeferred!: (error: unknown) => void;
  private waiters = 0;
  private settled = false;

  constructor(private readonly onAllAborted?: () => void) {
    this.promise = new Promise<T>((resolve, reject) => {
      this.resolveDeferred = resolve;
      this.rejectDeferred = reject;
    });
    void this.promise.catch(() => undefined);
  }

  get active(): boolean {
    return !this.settled && !this.controller.signal.aborted;
  }

  get hasActiveWaiters(): boolean {
    return this.waiters > 0 && this.active;
  }

  resolve(value: T): void {
    if (this.settled) return;
    this.settled = true;
    this.resolveDeferred(value);
  }

  reject(error: unknown): void {
    if (this.settled) return;
    this.settled = true;
    this.rejectDeferred(error);
  }

  wait(signal?: AbortSignal): Promise<T> {
    throwIfAborted(signal);
    this.waiters += 1;
    if (!signal) return this.promise;
    return new Promise<T>((resolve, reject) => {
      let done = false;
      const cleanup = () => {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        if (done) return;
        cleanup();
        this.waiters -= 1;
        const reason = abortError(signal);
        if (this.waiters === 0 && !this.settled) {
          this.controller.abort(reason);
          this.reject(reason);
          this.onAllAborted?.();
        }
        reject(reason);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.promise.then(
        (value) => {
          if (done) return;
          cleanup();
          resolve(value);
        },
        (error: unknown) => {
          if (done) return;
          cleanup();
          reject(error);
        },
      );
    });
  }
}

interface ListAppDataFilesOptions {
  readonly fields?: string;
  readonly maxPages?: number;
  readonly stopWhen?: (pageFiles: readonly GoogleDriveAppDataFile[]) => boolean;
}

class ConcurrencyLimiter {
  private active = 0;
  private lastStartAt = 0;
  private readonly queue: Array<() => void> = [];

  constructor(
    private readonly maxConcurrency: number,
    private readonly minIntervalMs = 0,
  ) {}

  async run<T>(signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> {
    throwIfAborted(signal);
    if (this.active >= this.maxConcurrency) {
      await new Promise<void>((resolve, reject) => {
        const start = () => {
          signal?.removeEventListener('abort', abort);
          resolve();
        };
        const abort = () => {
          this.queue.splice(this.queue.indexOf(start), 1);
          reject(signal!.reason);
        };
        this.queue.push(start);
        signal?.addEventListener('abort', abort, { once: true });
      });
    } else {
      this.active++;
    }
    try {
      throwIfAborted(signal);
      if (this.minIntervalMs > 0) {
        const now = Date.now();
        this.lastStartAt = Math.max(now, this.lastStartAt + this.minIntervalMs);
        if (this.lastStartAt > now) await sleepAbortable(this.lastStartAt - now, signal);
      }
      throwIfAborted(signal);
      return await task();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }
}

export function escapeDriveQueryString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function hashDirectory(scopedDirectory: string): string {
  return bytesToHex(sha256(utf8ToBytes(scopedDirectory))).slice(0, 32);
}

function splitScopedKey(
  rootId: string,
  key: string,
): { readonly dirHash: string; readonly fileName: string; readonly driveName: string } {
  const slashIndex = key.lastIndexOf('/');
  const directory = slashIndex >= 0 ? key.slice(0, slashIndex + 1) : '';
  const fileName = slashIndex >= 0 ? key.slice(slashIndex + 1) : key;
  if (!fileName || fileName.includes('/')) {
    throw new Error(`Invalid Google Drive object key: ${key}`);
  }
  const scopedDirectory = `${rootId}/${directory}`;
  const dirHash = hashDirectory(scopedDirectory);
  return {
    dirHash,
    fileName,
    driveName: `${dirHash}:${fileName}`,
  };
}

function parseGoogleErrorReasons(payload: unknown): readonly string[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const err = (payload as { readonly error?: unknown }).error;
  if (typeof err !== 'object' || err === null) return [];
  const reasons: string[] = [];
  const errors = (err as { readonly errors?: unknown }).errors;
  if (Array.isArray(errors)) {
    for (const item of errors) {
      if (typeof item === 'object' && item !== null) {
        const reason = (item as { readonly reason?: unknown }).reason;
        if (typeof reason === 'string') reasons.push(reason);
      }
    }
  }
  return reasons;
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  bytes: Uint8Array,
): { readonly contentType: string; readonly body: Uint8Array<ArrayBuffer> } {
  const boundary = `hb_gdrive_${crypto.randomUUID().replace(/-/g, '')}`;
  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata,
    )}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
  );
  const epilogue = encoder.encode(`\r\n--${boundary}--`);
  const merged = new Uint8Array(
    new ArrayBuffer(preamble.byteLength + bytes.byteLength + epilogue.byteLength),
  );
  merged.set(preamble, 0);
  merged.set(bytes, preamble.byteLength);
  merged.set(epilogue, preamble.byteLength + bytes.byteLength);
  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body: merged,
  };
}

/** 面向 Google Drive appDataFolder 的底层 HTTP 客户端，统一处理限流、退避重试与 401 刷新。 */
export class GoogleDriveAppDataClient {
  private readonly fetchImpl: typeof fetch;
  private readonly apiOrigin: string;
  private readonly signal?: GoogleDriveAbortSignalSource;
  private readonly createError?: GoogleDriveClientOptions['createError'];
  private readonly readLimiter: ConcurrencyLimiter;
  private readonly writeLimiter: ConcurrencyLimiter;

  constructor(
    private readonly tokenProvider: GoogleDriveTokenProvider,
    options?: GoogleDriveClientOptions,
  ) {
    this.fetchImpl = options?.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.apiOrigin = (options?.apiOrigin ?? DEFAULT_API_ORIGIN).replace(/\/+$/, '');
    this.signal = options?.signal;
    this.createError = options?.createError;
    this.readLimiter = new ConcurrencyLimiter(MAX_READ_CONCURRENCY);
    this.writeLimiter = new ConcurrencyLimiter(MAX_WRITE_CONCURRENCY, WRITE_MIN_INTERVAL_MS);
  }

  private async request(
    signal: AbortSignal | undefined,
    pathAndQuery: string,
    buildInit: () => RequestInit,
    allowMissing = false,
  ): Promise<Response | undefined> {
    let refreshedOn401 = false;
    let forceRefresh = false;
    for (let attempt = 0; ; attempt += 1) {
      throwIfAborted(signal);
      const accessToken = await abortable(
        this.tokenProvider.getAccessToken({ forceRefresh }),
        signal,
      );
      forceRefresh = false;
      throwIfAborted(signal);
      const baseInit = buildInit();
      const headers = new Headers(baseInit.headers);
      headers.set('Authorization', `Bearer ${accessToken}`);
      const response = await abortable(
        this.fetchImpl(`${this.apiOrigin}${pathAndQuery}`, {
          ...baseInit,
          headers,
          ...(signal ? { signal } : {}),
        }),
        signal,
      );
      throwIfAborted(signal);

      if (response.status === 404 && allowMissing) {
        return undefined;
      }

      if (response.status === 401 && !refreshedOn401) {
        refreshedOn401 = true;
        forceRefresh = true;
        continue;
      }

      if (response.status === 401) {
        throw this.createError?.authRevoked?.() ?? new GoogleAuthRevokedError();
      }

      if (response.ok) {
        return response;
      }

      const text = await abortable(
        response.text().catch(() => ''),
        signal,
      );
      throwIfAborted(signal);
      let parsedJson: unknown;
      try {
        parsedJson = text ? JSON.parse(text) : undefined;
      } catch {
        parsedJson = undefined;
      }
      const reasons = parseGoogleErrorReasons(parsedJson);

      if (response.status === 403 && reasons.includes('storageQuotaExceeded')) {
        throw this.createError?.quotaExceeded?.() ?? new GoogleDriveQuotaExceededError();
      }

      const retryable =
        response.status === 429 ||
        [500, 502, 503, 504].includes(response.status) ||
        (response.status === 403 && reasons.some((reason) => RATE_LIMIT_REASONS.has(reason)));

      if (retryable && attempt < MAX_RETRIES) {
        const delayMs =
          Math.min(8000, BASE_BACKOFF_MS * 2 ** attempt) + Math.floor(Math.random() * 250);
        await sleepAbortable(delayMs, signal);
        continue;
      }

      throw Object.assign(
        new Error(`Google Drive request failed (${response.status}): ${text.slice(0, 200)}`),
        { status: response.status, retryable },
      );
    }
  }

  async listAppDataFiles(
    query: string,
    pageSize = 1000,
    orderBy?: string,
    signal = resolveSignal(this.signal),
    options?: ListAppDataFilesOptions,
  ): Promise<readonly GoogleDriveAppDataFile[]> {
    const allFiles: GoogleDriveAppDataFile[] = [];
    const fields = options?.fields ?? DEFAULT_LIST_FIELDS;
    const maxPages = options?.maxPages;
    let pageToken: string | undefined;
    let pageCount = 0;
    do {
      const params = new URLSearchParams({
        spaces: 'appDataFolder',
        q: `${query} and trashed = false`,
        fields,
        pageSize: String(pageSize),
      });
      if (orderBy) params.set('orderBy', orderBy);
      if (pageToken) params.set('pageToken', pageToken);
      const parsed = await this.readLimiter.run(signal, async () => {
        const response = await this.request(signal, `/drive/v3/files?${params.toString()}`, () => ({
          method: 'GET',
          cache: 'no-store',
        }));
        return driveFileListSchema.parse(await abortable(response!.json(), signal));
      });
      throwIfAborted(signal);
      allFiles.push(...parsed.files);
      pageCount += 1;
      if (maxPages !== undefined && pageCount >= maxPages) break;
      if (options?.stopWhen?.(parsed.files)) break;
      pageToken = parsed.nextPageToken;
    } while (pageToken !== undefined);
    return allFiles;
  }

  async downloadFile(
    fileId: string,
    signal = resolveSignal(this.signal),
  ): Promise<Uint8Array | undefined> {
    return this.readLimiter.run(signal, async () => {
      const response = await this.request(
        signal,
        `/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        () => ({ method: 'GET', cache: 'no-store' }),
        true,
      );
      if (!response) return undefined;
      return new Uint8Array(await abortable(response.arrayBuffer(), signal));
    });
  }

  async uploadAppDataFile(
    name: string,
    appProperties: Record<string, string>,
    bytes: Uint8Array,
    signal = resolveSignal(this.signal),
  ): Promise<string> {
    const { contentType, body } = buildMultipartBody(
      {
        name,
        parents: ['appDataFolder'],
        appProperties,
      },
      bytes,
    );
    return this.writeLimiter.run(signal, async () => {
      const response = await this.request(
        signal,
        '/upload/drive/v3/files?uploadType=multipart&fields=id',
        () => ({
          method: 'POST',
          headers: { 'Content-Type': contentType },
          body,
        }),
      );
      const created = driveCreatedFileSchema.parse(await abortable(response!.json(), signal));
      return created.id;
    });
  }

  async updateAppDataFile(
    fileId: string,
    bytes: Uint8Array,
    signal = resolveSignal(this.signal),
  ): Promise<void> {
    const buffer = new ArrayBuffer(bytes.byteLength);
    const body = new Uint8Array(buffer);
    body.set(bytes);
    await this.writeLimiter.run(signal, () =>
      this.request(
        signal,
        `/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id`,
        () => ({
          method: 'PATCH',
          headers: { 'Content-Type': 'application/octet-stream' },
          body,
        }),
      ),
    );
  }

  async patchFileMetadata(
    fileId: string,
    metadata: Record<string, unknown>,
    signal = resolveSignal(this.signal),
  ): Promise<void> {
    const body = JSON.stringify(metadata);
    await this.writeLimiter.run(signal, () =>
      this.request(
        signal,
        `/drive/v3/files/${encodeURIComponent(fileId)}?fields=id`,
        () => ({
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body,
        }),
        true,
      ),
    );
  }

  async deleteFile(fileId: string, signal = resolveSignal(this.signal)): Promise<void> {
    await this.writeLimiter.run(signal, () =>
      this.request(
        signal,
        `/drive/v3/files/${encodeURIComponent(fileId)}`,
        () => ({ method: 'DELETE' }),
        true,
      ),
    );
  }
}

interface NameLookupResult {
  readonly id: string;
  readonly modifiedTime?: string;
  readonly inlineBytes?: Uint8Array;
}

interface PendingNameLookup {
  readonly key: string;
  readonly fileName: string;
  readonly driveName: string;
  readonly inline: boolean;
  version: number;
  readonly onFlush: Array<() => void>;
  readonly request: SharedRequest<NameLookupResult | undefined>;
}

interface DirReadResult {
  readonly files: readonly GoogleDriveAppDataFile[];
  readonly snapshotSeq: number;
}

interface PendingDirRead {
  readonly directory: string;
  readonly dirHash: string;
  readonly dirVersion: number;
  readonly snapshotSeq: number;
  readonly request: SharedRequest<DirReadResult>;
}

interface KeyFetchResult {
  readonly bytes: Uint8Array | undefined;
  readonly inline?: boolean;
  readonly backfillCommit?: InlineBackfillCommit;
}

interface InflightGet {
  readonly fresh: boolean;
  version: number;
  readonly request: SharedRequest<KeyFetchResult>;
  waiterCount: number;
  sameTurn: boolean;
}

class GoogleDriveObjectStorage implements ObjectStorage {
  private readonly client: GoogleDriveAppDataClient;
  private readonly fileIdsByKey = new Map<string, string>();
  private mutationSeq = 0;
  private readonly keyLastSeq = new Map<string, number>();
  private readonly dirVersions = new Map<string, number>();
  private readonly backfilledFileIds = new Set<string>();
  private readonly pendingNameQueue: PendingNameLookup[] = [];
  private readonly pendingNameByDriveName = new Map<string, PendingNameLookup>();
  private readonly inflightNameLookups = new Map<string, PendingNameLookup>();
  private nameFlushScheduled = false;
  private readonly pendingDirQueue: PendingDirRead[] = [];
  private readonly pendingDirByHash = new Map<string, PendingDirRead>();
  private readonly inflightDirReads = new Map<string, PendingDirRead>();
  private dirFlushScheduled = false;
  private readonly inflightGets = new Map<string, InflightGet>();

  constructor(private readonly options: GoogleDriveObjectStorageOptions) {
    if (!isValidGoogleDriveRootId(options.rootId)) {
      throw new Error(`Invalid Google Drive rootId: ${options.rootId}`);
    }
    this.client = new GoogleDriveAppDataClient(options.tokenProvider, {
      fetch: options.fetch,
      apiOrigin: options.apiOrigin,
      createError: options.createError,
    });
  }

  private bumpKeyVersion(key: string): number {
    const next = ++this.mutationSeq;
    this.keyLastSeq.set(key, next);
    return next;
  }

  private invalidateKey(key: string): void {
    this.bumpKeyVersion(key);
    this.fileIdsByKey.delete(key);
    this.inflightGets.delete(`0:${key}`);
    this.inflightGets.delete(`1:${key}`);
    this.inflightGets.delete(`2:${key}`);
    const { dirHash, driveName } = splitScopedKey(this.options.rootId, key);
    this.dirVersions.set(dirHash, (this.dirVersions.get(dirHash) ?? 0) + 1);
    this.pendingNameByDriveName.delete(driveName);
    this.inflightNameLookups.delete(driveName);
    this.pendingDirByHash.delete(dirHash);
    this.inflightDirReads.delete(dirHash);
  }

  private lookupFile(
    key: string,
    fileName: string,
    driveName: string,
    fresh: boolean,
    signal: AbortSignal | undefined,
    onFlush?: () => void,
  ): Promise<NameLookupResult | undefined> {
    throwIfAborted(signal);
    const currentVersion = this.keyLastSeq.get(key) ?? 0;
    const pending = this.pendingNameByDriveName.get(driveName);
    if (pending && pending.request.active && pending.version === currentVersion) {
      if (fresh) {
        // 同轮复用未发出的队列项时仍须推进版本号，防止旧在途 readdir 覆盖其结果。
        pending.version = this.bumpKeyVersion(key);
      }
      if (onFlush) pending.onFlush.push(onFlush);
      return pending.request.wait(signal);
    }
    if (!fresh) {
      const inflight = this.inflightNameLookups.get(driveName);
      if (inflight && inflight.request.active && inflight.version === currentVersion) {
        return inflight.request.wait(signal);
      }
    }
    // fresh 查询推进版本号，避免更早发出但晚到的非 fresh 查询用旧 fileId 反向覆盖缓存。
    const version = fresh ? this.bumpKeyVersion(key) : currentVersion;
    const entry: PendingNameLookup = {
      key,
      fileName,
      driveName,
      inline: isInlineMetadataFile(fileName),
      version,
      onFlush: onFlush ? [onFlush] : [],
      request: new SharedRequest<NameLookupResult | undefined>(() => {
        if (this.pendingNameByDriveName.get(driveName) === entry) {
          this.pendingNameByDriveName.delete(driveName);
        }
        if (this.inflightNameLookups.get(driveName) === entry) {
          this.inflightNameLookups.delete(driveName);
        }
      }),
    };
    this.pendingNameQueue.push(entry);
    this.pendingNameByDriveName.set(driveName, entry);
    if (!this.nameFlushScheduled) {
      this.nameFlushScheduled = true;
      scheduleBatchTurn(() => this.flushNameLookups());
    }
    return entry.request.wait(signal);
  }

  private flushNameLookups(): void {
    this.nameFlushScheduled = false;
    const rawEntries = this.pendingNameQueue.splice(0);
    // 批次发出当下同步关闭对应 fresh 请求的复用资格，不依赖第二个 MessageChannel 回调顺序。
    for (const entry of rawEntries) {
      for (const fn of entry.onFlush) fn();
      entry.onFlush.length = 0;
    }
    const entries = rawEntries.filter((entry) => entry.request.hasActiveWaiters);
    this.pendingNameByDriveName.clear();
    if (entries.length === 0) return;

    const batches: PendingNameLookup[][] = [];
    let current: PendingNameLookup[] = [];
    let currentNames = new Set<string>();
    let currentQueryLen = 0;
    for (const entry of entries) {
      const isNewName = !currentNames.has(entry.driveName);
      const clauseLen = isNewName ? escapeDriveQueryString(entry.driveName).length + 13 : 0;
      if (
        current.length > 0 &&
        isNewName &&
        (currentNames.size >= MAX_NAME_BATCH ||
          currentQueryLen + clauseLen > MAX_BATCH_QUERY_LENGTH)
      ) {
        batches.push(current);
        current = [];
        currentNames = new Set<string>();
        currentQueryLen = 0;
      }
      current.push(entry);
      if (isNewName) {
        currentNames.add(entry.driveName);
        currentQueryLen += clauseLen;
      }
    }
    if (current.length > 0) batches.push(current);

    for (const batch of batches) {
      this.runNameLookupBatch(batch);
    }
  }

  private runNameLookupBatch(batch: readonly PendingNameLookup[]): void {
    for (const entry of batch) {
      if ((this.keyLastSeq.get(entry.key) ?? 0) === entry.version && entry.request.active) {
        this.inflightNameLookups.set(entry.driveName, entry);
      }
    }
    const batchController = new AbortController();
    let remainingActive = batch.length;
    const onEntryAbort = (reason: unknown) => {
      remainingActive -= 1;
      if (remainingActive === 0) batchController.abort(reason);
    };
    const abortListeners: Array<{ signal: AbortSignal; listener: () => void }> = [];
    for (const entry of batch) {
      const signal = entry.request.controller.signal;
      if (signal.aborted) {
        onEntryAbort(signal.reason);
      } else {
        const listener = () => onEntryAbort(signal.reason);
        signal.addEventListener('abort', listener, { once: true });
        abortListeners.push({ signal, listener });
      }
    }
    if (remainingActive === 0) {
      for (const entry of batch) {
        entry.request.reject(batchController.signal.reason ?? abortError());
        if (this.inflightNameLookups.get(entry.driveName) === entry) {
          this.inflightNameLookups.delete(entry.driveName);
        }
      }
      return;
    }

    const uniqueNames = [...new Set(batch.map((entry) => entry.driveName))];
    const single = uniqueNames.length === 1;
    const needsInline = batch.some((entry) => entry.inline);
    const query = single
      ? `name = '${escapeDriveQueryString(uniqueNames[0]!)}'`
      : `(${uniqueNames.map((name) => `name = '${escapeDriveQueryString(name)}'`).join(' or ')})`;
    const remainingNames = single ? undefined : new Set(uniqueNames);
    const fields = needsInline ? INLINE_LIST_FIELDS : ID_NAME_LIST_FIELDS;
    const toLookupResult = (
      entry: PendingNameLookup,
      file: GoogleDriveAppDataFile | undefined,
    ): NameLookupResult | undefined => {
      if (!file) return undefined;
      const inlineBytes =
        entry.inline && file.appProperties?.v ? decodeBase64(file.appProperties.v) : undefined;
      return {
        id: file.id,
        modifiedTime: file.modifiedTime,
        inlineBytes,
      };
    };

    void this.client
      .listAppDataFiles(
        query,
        single ? 1 : 1000,
        'modifiedTime desc',
        batchController.signal,
        single
          ? {
              fields,
              stopWhen: (pageFiles) => pageFiles.length > 0,
            }
          : {
              fields,
              stopWhen: (pageFiles) => {
                for (const file of pageFiles) remainingNames!.delete(file.name);
                return remainingNames!.size === 0;
              },
            },
      )
      .then(
        (files) => {
          if (single) {
            const latest = files[0];
            for (const entry of batch) {
              if ((this.keyLastSeq.get(entry.key) ?? 0) === entry.version) {
                if (latest !== undefined) this.fileIdsByKey.set(entry.key, latest.id);
                else this.fileIdsByKey.delete(entry.key);
              }
              entry.request.resolve(toLookupResult(entry, latest));
            }
            return;
          }
          const latestByName = new Map<string, GoogleDriveAppDataFile>();
          for (const file of files) {
            if (!latestByName.has(file.name)) latestByName.set(file.name, file);
          }
          for (const entry of batch) {
            const latest = latestByName.get(entry.driveName);
            if ((this.keyLastSeq.get(entry.key) ?? 0) === entry.version) {
              if (latest !== undefined) this.fileIdsByKey.set(entry.key, latest.id);
              else this.fileIdsByKey.delete(entry.key);
            }
            entry.request.resolve(toLookupResult(entry, latest));
          }
        },
        (error: unknown) => {
          for (const entry of batch) {
            entry.request.reject(error);
          }
        },
      )
      .finally(() => {
        for (const { signal, listener } of abortListeners) {
          signal.removeEventListener('abort', listener);
        }
        for (const entry of batch) {
          if (this.inflightNameLookups.get(entry.driveName) === entry) {
            this.inflightNameLookups.delete(entry.driveName);
          }
        }
      });
  }

  private listDirectoryFiles(
    directory: string,
    dirHash: string,
    signal: AbortSignal | undefined,
  ): Promise<DirReadResult> {
    throwIfAborted(signal);
    const currentDirVersion = this.dirVersions.get(dirHash) ?? 0;
    const pending = this.pendingDirByHash.get(dirHash);
    if (pending && pending.request.active && pending.dirVersion === currentDirVersion) {
      return pending.request.wait(signal);
    }
    const inflight = this.inflightDirReads.get(dirHash);
    if (inflight && inflight.request.active && inflight.dirVersion === currentDirVersion) {
      return inflight.request.wait(signal);
    }
    const entry: PendingDirRead = {
      directory,
      dirHash,
      dirVersion: currentDirVersion,
      snapshotSeq: this.mutationSeq,
      request: new SharedRequest<DirReadResult>(() => {
        if (this.pendingDirByHash.get(dirHash) === entry) {
          this.pendingDirByHash.delete(dirHash);
        }
        if (this.inflightDirReads.get(dirHash) === entry) {
          this.inflightDirReads.delete(dirHash);
        }
      }),
    };
    this.pendingDirQueue.push(entry);
    this.pendingDirByHash.set(dirHash, entry);
    if (!this.dirFlushScheduled) {
      this.dirFlushScheduled = true;
      scheduleBatchTurn(() => this.flushDirReads());
    }
    return entry.request.wait(signal);
  }

  private flushDirReads(): void {
    this.dirFlushScheduled = false;
    const entries = this.pendingDirQueue
      .splice(0)
      .filter((entry) => entry.request.hasActiveWaiters);
    this.pendingDirByHash.clear();
    if (entries.length === 0) return;

    const batches: PendingDirRead[][] = [];
    let current: PendingDirRead[] = [];
    let currentHashes = new Set<string>();
    let currentQueryLen = 0;
    for (const entry of entries) {
      const isNewHash = !currentHashes.has(entry.dirHash);
      const clauseLen = isNewHash ? escapeDriveQueryString(entry.dirHash).length + 46 : 0;
      if (
        current.length > 0 &&
        isNewHash &&
        (currentHashes.size >= MAX_DIR_BATCH ||
          currentQueryLen + clauseLen > MAX_BATCH_QUERY_LENGTH)
      ) {
        batches.push(current);
        current = [];
        currentHashes = new Set<string>();
        currentQueryLen = 0;
      }
      current.push(entry);
      if (isNewHash) {
        currentHashes.add(entry.dirHash);
        currentQueryLen += clauseLen;
      }
    }
    if (current.length > 0) batches.push(current);

    for (const batch of batches) {
      this.runDirReadBatch(batch);
    }
  }

  private runDirReadBatch(batch: readonly PendingDirRead[]): void {
    for (const entry of batch) {
      if ((this.dirVersions.get(entry.dirHash) ?? 0) === entry.dirVersion && entry.request.active) {
        this.inflightDirReads.set(entry.dirHash, entry);
      }
    }
    const batchController = new AbortController();
    let remainingActive = batch.length;
    const onEntryAbort = (reason: unknown) => {
      remainingActive -= 1;
      if (remainingActive === 0) batchController.abort(reason);
    };
    const abortListeners: Array<{ signal: AbortSignal; listener: () => void }> = [];
    for (const entry of batch) {
      const signal = entry.request.controller.signal;
      if (signal.aborted) {
        onEntryAbort(signal.reason);
      } else {
        const listener = () => onEntryAbort(signal.reason);
        signal.addEventListener('abort', listener, { once: true });
        abortListeners.push({ signal, listener });
      }
    }
    if (remainingActive === 0) {
      for (const entry of batch) {
        entry.request.reject(batchController.signal.reason ?? abortError());
        if (this.inflightDirReads.get(entry.dirHash) === entry) {
          this.inflightDirReads.delete(entry.dirHash);
        }
      }
      return;
    }

    const uniqueHashes = [...new Set(batch.map((entry) => entry.dirHash))];
    const single = uniqueHashes.length === 1;
    const query = single
      ? `appProperties has { key='d' and value='${escapeDriveQueryString(uniqueHashes[0]!)}' }`
      : `(${uniqueHashes
          .map(
            (dirHash) =>
              `appProperties has { key='d' and value='${escapeDriveQueryString(dirHash)}' }`,
          )
          .join(' or ')})`;

    void this.client
      .listAppDataFiles(query, 1000, 'modifiedTime desc', batchController.signal, {
        fields: ID_NAME_LIST_FIELDS,
      })
      .then(
        (files) => {
          if (single) {
            for (const entry of batch) {
              entry.request.resolve({ files, snapshotSeq: entry.snapshotSeq });
            }
            return;
          }
          const byHash = new Map<string, GoogleDriveAppDataFile[]>();
          for (const dirHash of uniqueHashes) byHash.set(dirHash, []);
          for (const file of files) {
            const colon = file.name.indexOf(':');
            if (colon <= 0) continue;
            byHash.get(file.name.slice(0, colon))?.push(file);
          }
          for (const entry of batch) {
            entry.request.resolve({
              files: byHash.get(entry.dirHash) ?? [],
              snapshotSeq: entry.snapshotSeq,
            });
          }
        },
        (error: unknown) => {
          for (const entry of batch) {
            entry.request.reject(error);
          }
        },
      )
      .finally(() => {
        for (const { signal, listener } of abortListeners) {
          signal.removeEventListener('abort', listener);
        }
        for (const entry of batch) {
          if (this.inflightDirReads.get(entry.dirHash) === entry) {
            this.inflightDirReads.delete(entry.dirHash);
          }
        }
      });
  }

  private async fetchKeyBytes(
    key: string,
    fileName: string,
    driveName: string,
    fresh: boolean,
    bypassInline: boolean,
    signal: AbortSignal | undefined,
    connectionSignal: AbortSignal | undefined,
    onVersionChange?: (version: number) => void,
    onLookupFlush?: () => void,
  ): Promise<KeyFetchResult> {
    if (!fresh) {
      const cachedId = this.fileIdsByKey.get(key);
      if (cachedId) {
        const cachedBytes = await this.client.downloadFile(cachedId, signal);
        if (cachedBytes !== undefined) return { bytes: cachedBytes };
        if (this.fileIdsByKey.get(key) === cachedId) {
          onVersionChange?.(this.bumpKeyVersion(key));
          this.fileIdsByKey.delete(key);
        }
      }
    }

    const latest = await this.lookupFile(key, fileName, driveName, fresh, signal, onLookupFlush);
    if (!latest) return { bytes: undefined };
    if (!bypassInline && latest.inlineBytes !== undefined) {
      return { bytes: latest.inlineBytes.slice(), inline: true };
    }
    const bytes = await this.client.downloadFile(latest.id, signal);
    // 回填动作与只读 get() 解耦：仅构造延迟提交闭包，由上层确认库标记与内容有效后再决定是否 PATCH。
    let backfillCommit: InlineBackfillCommit | undefined;
    if (
      bytes !== undefined &&
      isInlineMetadataFile(fileName) &&
      bytes.byteLength > 0 &&
      bytes.byteLength <= MAX_INLINE_BYTES &&
      latest.modifiedTime &&
      !this.backfilledFileIds.has(latest.id) &&
      (latest.inlineBytes === undefined || !equalBytes(latest.inlineBytes, bytes))
    ) {
      const fileId = latest.id;
      const modifiedTime = latest.modifiedTime;
      const encoded = encodeBase64(bytes);
      backfillCommit = () => {
        if (connectionSignal?.aborted || this.backfilledFileIds.has(fileId)) return;
        this.backfilledFileIds.add(fileId);
        void this.client
          .patchFileMetadata(
            fileId,
            { appProperties: { v: encoded }, modifiedTime },
            connectionSignal,
          )
          .catch(() => undefined);
      };
    }
    return { bytes, backfillCommit };
  }

  async get(key: string, options?: ObjectStorageGetOptions): Promise<Uint8Array | undefined> {
    // 同一次对象操作的分页、令牌刷新和后续请求不能借用重连后的信号。
    const signal = resolveSignal(this.options.signal);
    throwIfAborted(signal);
    const { fileName, driveName } = splitScopedKey(this.options.rootId, key);
    const bypassInline = isBypassInline(options);
    const fresh = bypassInline || options?.fresh === true;
    const backfillCollector = getInlineBackfillCollector(options);
    const currentVersion = this.keyLastSeq.get(key) ?? 0;
    const exactSlot = `${bypassInline ? '2' : fresh ? '1' : '0'}:${key}`;
    const isReusable = (item: InflightGet | undefined): item is InflightGet =>
      item !== undefined &&
      item.request.active &&
      item.version === currentVersion &&
      (!fresh || item.sameTurn);
    const exactCandidate = this.inflightGets.get(exactSlot);
    const candidate = isReusable(exactCandidate)
      ? exactCandidate
      : !fresh
        ? (() => {
            const freshCandidate = this.inflightGets.get(`1:${key}`);
            if (isReusable(freshCandidate)) return freshCandidate;
            const strictCandidate = this.inflightGets.get(`2:${key}`);
            return isReusable(strictCandidate) ? strictCandidate : undefined;
          })()
        : undefined;
    if (candidate) {
      candidate.waiterCount += 1;
      const result = await candidate.request.wait(signal);
      if (result.inline) notifyInlineRead(options);
      if (result.backfillCommit) backfillCollector?.(result.backfillCommit);
      return result.bytes?.slice();
    }

    const request = new SharedRequest<KeyFetchResult>(() => {
      if (this.inflightGets.get(exactSlot) === entry) {
        this.inflightGets.delete(exactSlot);
      }
    });
    const entry: InflightGet = {
      fresh,
      version: currentVersion,
      request,
      waiterCount: 1,
      sameTurn: true,
    };
    this.inflightGets.set(exactSlot, entry);
    const closeSameTurn = () => {
      entry.sameTurn = false;
    };
    const fetchPromise = this.fetchKeyBytes(
      key,
      fileName,
      driveName,
      fresh,
      bypassInline,
      request.controller.signal,
      signal,
      (nextVersion) => {
        if (this.inflightGets.get(exactSlot) === entry) {
          entry.version = nextVersion;
        }
      },
      fresh ? closeSameTurn : undefined,
    );
    // fresh 路径在首段同步调用 lookupFile 时会推进 keyLastSeq，需立刻对齐以支持同轮去重。
    if (this.inflightGets.get(exactSlot) === entry) {
      entry.version = this.keyLastSeq.get(key) ?? 0;
    }
    void fetchPromise
      .then(
        (result) => request.resolve(result),
        (error: unknown) => request.reject(error),
      )
      .finally(() => {
        if (this.inflightGets.get(exactSlot) === entry) {
          this.inflightGets.delete(exactSlot);
        }
      });
    const result = await request.wait(signal);
    if (result.inline) notifyInlineRead(options);
    if (result.backfillCommit) backfillCollector?.(result.backfillCommit);
    return entry.waiterCount > 1 ? result.bytes?.slice() : result.bytes;
  }

  async prefetchKeys(keys: readonly string[]): Promise<void> {
    const signal = resolveSignal(this.options.signal);
    throwIfAborted(signal);
    const tasks: Array<Promise<NameLookupResult | undefined>> = [];
    for (const key of keys) {
      if (this.fileIdsByKey.has(key)) continue;
      const { fileName, driveName } = splitScopedKey(this.options.rootId, key);
      tasks.push(this.lookupFile(key, fileName, driveName, false, signal));
    }
    if (tasks.length === 0) return;
    await Promise.all(tasks);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const { dirHash, fileName, driveName } = splitScopedKey(this.options.rootId, key);
    this.invalidateKey(key);
    const appProperties: Record<string, string> = {
      t: 'hb_obj',
      root: this.options.rootId,
      d: dirHash,
    };
    if (
      isInlineMetadataFile(fileName) &&
      bytes.byteLength > 0 &&
      bytes.byteLength <= MAX_INLINE_BYTES
    ) {
      appProperties.v = encodeBase64(bytes);
    }
    const id = await this.client.uploadAppDataFile(
      driveName,
      appProperties,
      bytes,
      resolveSignal(this.options.signal),
    );
    this.invalidateKey(key);
    this.fileIdsByKey.set(key, id);
  }

  async delete(key: string): Promise<void> {
    const signal = resolveSignal(this.options.signal);
    const { driveName } = splitScopedKey(this.options.rootId, key);
    const cachedId = this.fileIdsByKey.get(key);
    this.invalidateKey(key);
    const files = await this.client.listAppDataFiles(
      `name = '${escapeDriveQueryString(driveName)}'`,
      100,
      undefined,
      signal,
      { fields: ID_NAME_LIST_FIELDS },
    );
    const targetIds = new Set(files.map((item) => item.id));
    if (cachedId) targetIds.add(cachedId);
    for (const fileId of targetIds) {
      await this.client.deleteFile(fileId, signal);
    }
    this.invalidateKey(key);
  }

  async readdir(directory: string, namePrefix = ''): Promise<readonly string[]> {
    if (directory !== '' && !directory.endsWith('/')) {
      throw new Error(`Invalid Google Drive object directory: ${directory}`);
    }
    const signal = resolveSignal(this.options.signal);
    const scopedDirectory = `${this.options.rootId}/${directory}`;
    const dirHash = hashDirectory(scopedDirectory);
    const prefixTag = `${dirHash}:`;
    const { files, snapshotSeq } = await this.listDirectoryFiles(directory, dirHash, signal);
    const keys = new Set<string>();
    const seen = new Set<string>();
    for (const file of files) {
      if (!file.name.startsWith(prefixTag)) continue;
      const entryName = file.name.slice(prefixTag.length);
      if (!entryName || entryName.includes('/')) continue;
      const logicalKey = `${directory}${entryName}`;
      if (!seen.has(logicalKey)) {
        seen.add(logicalKey);
        if ((this.keyLastSeq.get(logicalKey) ?? 0) <= snapshotSeq) {
          this.fileIdsByKey.set(logicalKey, file.id);
        }
      }
      if (entryName.startsWith(namePrefix)) {
        keys.add(logicalKey);
      }
    }
    return [...keys].sort((a, b) => a.localeCompare(b));
  }
}

export function createGoogleDriveObjectStorage(
  options: GoogleDriveObjectStorageOptions,
): ObjectStorage {
  return new GoogleDriveObjectStorage(options);
}
