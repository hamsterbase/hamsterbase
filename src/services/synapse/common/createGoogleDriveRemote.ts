import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { ObjectStorage, ObjectStorageGetOptions } from '@hamsterbase-vendor/synapse';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { sleepAbortable, throwIfAborted } from '@/base/utils/abortSignal';
import { randomUuid } from '@/base/utils/randomUuid';
import { isValidGoogleDriveRootId } from '@/core/googleDriveFormSchema';
import { parseRecoveryPhrase } from '@/core/recoveryPhrase';
import {
  GoogleAuthRevokedError,
  GoogleDriveQuotaExceededError,
  type GoogleDriveLibraryManifest,
  type GoogleDriveTokenProvider,
} from '@/core/googleDrive';
import { resolveGoogleDriveApiOrigin } from './googleDriveOAuth';

const MAX_READ_CONCURRENCY = 8;
const MAX_WRITE_CONCURRENCY = 3;
const WRITE_MIN_INTERVAL_MS = 120;
const MAX_RETRIES = 5;
const BASE_BACKOFF_MS = 400;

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

const manifestSchema = z.object({
  version: z.literal(1),
  id: z.string().refine(isValidGoogleDriveRootId),
  name: z.string().min(1),
  createdAt: z.number(),
  recoveryPhrase: z.string().min(1),
});

export type AbortSignalSource = AbortSignal | (() => AbortSignal);

export interface GoogleDriveTransportOptions {
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignalSource;
}

function resolveSignal(source?: AbortSignalSource): AbortSignal | undefined {
  return typeof source === 'function' ? source() : source;
}

class ConcurrencyLimiter {
  private active = 0;
  private lastStartAt = 0;
  private readonly queue: Array<() => void> = [];

  constructor(
    private readonly maxConcurrency: number,
    private readonly minIntervalMs = 0,
    private readonly signal?: AbortSignalSource,
  ) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    throwIfAborted(resolveSignal(this.signal));
    if (this.active >= this.maxConcurrency) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      const signal = resolveSignal(this.signal);
      throwIfAborted(signal);
      if (this.minIntervalMs > 0) {
        const now = Date.now();
        const waitMs = this.lastStartAt + this.minIntervalMs - now;
        this.lastStartAt = Math.max(now, this.lastStartAt + this.minIntervalMs);
        if (waitMs > 0) {
          await sleepAbortable(waitMs, signal);
        }
      }
      throwIfAborted(resolveSignal(this.signal));
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

function escapeDriveQueryString(value: string): string {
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
    throw new Error(localize('googleDrive.invalidObjectKey', { key }));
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
  const boundary = `hb_gdrive_${randomUuid().replace(/-/g, '')}`;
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

class GoogleDriveHttpClient {
  private readonly fetchImpl: typeof fetch;
  private readonly apiOrigin: string;
  private readonly signal?: AbortSignalSource;
  readonly readLimiter: ConcurrencyLimiter;
  readonly writeLimiter: ConcurrencyLimiter;

  constructor(
    private readonly tokenProvider: GoogleDriveTokenProvider,
    options?: GoogleDriveTransportOptions,
  ) {
    this.fetchImpl = options?.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.apiOrigin = resolveGoogleDriveApiOrigin();
    this.signal = options?.signal;
    this.readLimiter = new ConcurrencyLimiter(MAX_READ_CONCURRENCY, 0, this.signal);
    this.writeLimiter = new ConcurrencyLimiter(
      MAX_WRITE_CONCURRENCY,
      WRITE_MIN_INTERVAL_MS,
      this.signal,
    );
  }

  async request(
    pathAndQuery: string,
    buildInit: () => RequestInit,
    allowMissing = false,
  ): Promise<Response | undefined> {
    let refreshedOn401 = false;
    for (let attempt = 0; ; attempt += 1) {
      throwIfAborted(resolveSignal(this.signal));
      const accessToken = await this.tokenProvider.getAccessToken({
        forceRefresh: refreshedOn401,
      });
      throwIfAborted(resolveSignal(this.signal));
      const baseInit = buildInit();
      const headers = new Headers(baseInit.headers);
      headers.set('Authorization', `Bearer ${accessToken}`);
      const signal = resolveSignal(this.signal);
      const response = await this.fetchImpl(`${this.apiOrigin}${pathAndQuery}`, {
        ...baseInit,
        headers,
        ...(signal ? { signal } : {}),
      });

      if (response.status === 404 && allowMissing) {
        return undefined;
      }

      if (response.status === 401 && !refreshedOn401) {
        refreshedOn401 = true;
        continue;
      }

      if (response.status === 401) {
        throw new GoogleAuthRevokedError();
      }

      if (response.ok) {
        return response;
      }

      const text = await response.text().catch(() => '');
      let parsedJson: unknown;
      try {
        parsedJson = text ? JSON.parse(text) : undefined;
      } catch {
        parsedJson = undefined;
      }
      const reasons = parseGoogleErrorReasons(parsedJson);

      if (response.status === 403 && reasons.includes('storageQuotaExceeded')) {
        throw new GoogleDriveQuotaExceededError();
      }

      const retryable =
        response.status === 429 ||
        [500, 502, 503, 504].includes(response.status) ||
        (response.status === 403 && reasons.some((reason) => RATE_LIMIT_REASONS.has(reason)));

      if (retryable && attempt < MAX_RETRIES) {
        const delayMs =
          Math.min(8000, BASE_BACKOFF_MS * 2 ** attempt) + Math.floor(Math.random() * 250);
        await sleepAbortable(delayMs, resolveSignal(this.signal));
        continue;
      }

      throw Object.assign(
        new Error(
          localize('googleDrive.requestFailed', {
            status: response.status,
            detail: text.slice(0, 200),
          }),
        ),
        { status: response.status },
      );
    }
  }

  async listAppDataFiles(
    query: string,
    pageSize = 1000,
    orderBy?: string,
  ): Promise<z.infer<typeof driveFileListSchema>['files']> {
    const allFiles: z.infer<typeof driveFileListSchema>['files'] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        spaces: 'appDataFolder',
        q: `${query} and trashed = false`,
        fields: 'nextPageToken,files(id,name,modifiedTime,appProperties)',
        pageSize: String(pageSize),
      });
      if (orderBy) params.set('orderBy', orderBy);
      if (pageToken) params.set('pageToken', pageToken);
      const response = await this.readLimiter.run(() =>
        this.request(`/drive/v3/files?${params.toString()}`, () => ({
          method: 'GET',
          cache: 'no-store',
        })),
      );
      const parsed = driveFileListSchema.parse(await response!.json());
      allFiles.push(...parsed.files);
      pageToken = parsed.nextPageToken;
    } while (pageToken !== undefined);
    return allFiles;
  }

  async downloadFile(fileId: string): Promise<Uint8Array | undefined> {
    const response = await this.readLimiter.run(() =>
      this.request(
        `/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        () => ({ method: 'GET' }),
        true,
      ),
    );
    if (!response) return undefined;
    return new Uint8Array(await response.arrayBuffer());
  }

  async uploadAppDataFile(
    name: string,
    appProperties: Record<string, string>,
    bytes: Uint8Array,
  ): Promise<string> {
    const { contentType, body } = buildMultipartBody(
      {
        name,
        parents: ['appDataFolder'],
        appProperties,
      },
      bytes,
    );
    const response = await this.writeLimiter.run(() =>
      this.request('/upload/drive/v3/files?uploadType=multipart&fields=id', () => ({
        method: 'POST',
        headers: { 'Content-Type': contentType },
        body,
      })),
    );
    const created = driveCreatedFileSchema.parse(await response!.json());
    return created.id;
  }

  async updateAppDataFile(fileId: string, bytes: Uint8Array): Promise<void> {
    const buffer = new ArrayBuffer(bytes.byteLength);
    const body = new Uint8Array(buffer);
    body.set(bytes);
    await this.writeLimiter.run(() =>
      this.request(
        `/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id`,
        () => ({
          method: 'PATCH',
          headers: { 'Content-Type': 'application/octet-stream' },
          body,
        }),
      ),
    );
  }

  async deleteFile(fileId: string): Promise<void> {
    await this.writeLimiter.run(() =>
      this.request(
        `/drive/v3/files/${encodeURIComponent(fileId)}`,
        () => ({ method: 'DELETE' }),
        true,
      ),
    );
  }
}

class GoogleDriveObjectStorage implements ObjectStorage {
  private readonly client: GoogleDriveHttpClient;
  private readonly fileIdsByKey = new Map<string, string>();

  constructor(
    private readonly rootId: string,
    tokenProvider: GoogleDriveTokenProvider,
    options?: GoogleDriveTransportOptions,
  ) {
    if (!isValidGoogleDriveRootId(rootId)) {
      throw new Error(localize('googleDrive.invalidRootId'));
    }
    this.client = new GoogleDriveHttpClient(tokenProvider, options);
  }

  async get(key: string, options?: ObjectStorageGetOptions): Promise<Uint8Array | undefined> {
    const fresh = options?.fresh === true;
    if (!fresh) {
      const cachedId = this.fileIdsByKey.get(key);
      if (cachedId) {
        const cachedBytes = await this.client.downloadFile(cachedId);
        if (cachedBytes !== undefined) return cachedBytes;
        this.fileIdsByKey.delete(key);
      }
    }

    const { driveName } = splitScopedKey(this.rootId, key);
    const files = await this.client.listAppDataFiles(
      `name = '${escapeDriveQueryString(driveName)}'`,
      10,
      'modifiedTime desc',
    );
    const latest = files[0];
    if (!latest) return undefined;
    this.fileIdsByKey.set(key, latest.id);
    return this.client.downloadFile(latest.id);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const { dirHash, driveName } = splitScopedKey(this.rootId, key);
    const id = await this.client.uploadAppDataFile(
      driveName,
      {
        t: 'hb_obj',
        root: this.rootId,
        d: dirHash,
      },
      bytes,
    );
    this.fileIdsByKey.set(key, id);
  }

  async delete(key: string): Promise<void> {
    const { driveName } = splitScopedKey(this.rootId, key);
    const cachedId = this.fileIdsByKey.get(key);
    this.fileIdsByKey.delete(key);
    const files = await this.client.listAppDataFiles(
      `name = '${escapeDriveQueryString(driveName)}'`,
      100,
    );
    const targetIds = new Set(files.map((item) => item.id));
    if (cachedId) targetIds.add(cachedId);
    for (const fileId of targetIds) {
      await this.client.deleteFile(fileId);
    }
  }

  async readdir(directory: string, namePrefix = ''): Promise<readonly string[]> {
    if (directory !== '' && !directory.endsWith('/')) {
      throw new Error(localize('googleDrive.invalidObjectDirectory', { directory }));
    }
    const scopedDirectory = `${this.rootId}/${directory}`;
    const dirHash = hashDirectory(scopedDirectory);
    const prefixTag = `${dirHash}:`;
    const files = await this.client.listAppDataFiles(
      `appProperties has { key='d' and value='${escapeDriveQueryString(dirHash)}' }`,
      1000,
      'modifiedTime desc',
    );
    const keys = new Set<string>();
    for (const file of files) {
      if (!file.name.startsWith(prefixTag)) continue;
      const entryName = file.name.slice(prefixTag.length);
      if (!entryName || entryName.includes('/')) continue;
      const logicalKey = `${directory}${entryName}`;
      if (!this.fileIdsByKey.has(logicalKey)) {
        this.fileIdsByKey.set(logicalKey, file.id);
      }
      if (entryName.startsWith(namePrefix)) {
        keys.add(logicalKey);
      }
    }
    // oxlint-disable-next-line unicorn/no-array-sort -- 与 S3ObjectStorage 一致，兼容当前编译目标。
    return [...keys].sort((a, b) => a.localeCompare(b));
  }
}

export function createGoogleDriveRemote(
  rootId: string,
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): ObjectStorage {
  return new GoogleDriveObjectStorage(rootId, tokenProvider, options);
}

function manifestFileName(rootId: string): string {
  return `hb-manifest:${rootId}.json`;
}

function parseManifestBytes(bytes: Uint8Array | undefined): GoogleDriveLibraryManifest | undefined {
  if (!bytes) return undefined;
  try {
    const parsed = manifestSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (!parsed.success) return undefined;
    const normalizedPhrase = parseRecoveryPhrase(parsed.data.recoveryPhrase);
    if (!normalizedPhrase) return undefined;
    return {
      ...parsed.data,
      recoveryPhrase: normalizedPhrase,
    };
  } catch {
    return undefined;
  }
}

export async function findGoogleDriveLibraryManifest(
  rootId: string,
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): Promise<GoogleDriveLibraryManifest | undefined> {
  const client = new GoogleDriveHttpClient(tokenProvider, options);
  const files = await client.listAppDataFiles(
    `appProperties has { key='t' and value='hb_lib' } and appProperties has { key='id' and value='${escapeDriveQueryString(
      rootId,
    )}' }`,
    10,
    'modifiedTime desc',
  );
  for (const file of files) {
    const manifest = parseManifestBytes(await client.downloadFile(file.id));
    if (manifest) return manifest;
  }
  return undefined;
}

export async function listGoogleDriveLibraryManifests(
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): Promise<readonly GoogleDriveLibraryManifest[]> {
  const client = new GoogleDriveHttpClient(tokenProvider, options);
  const files = await client.listAppDataFiles(
    `appProperties has { key='t' and value='hb_lib' }`,
    1000,
    'modifiedTime desc',
  );
  const manifestsById = new Map<string, GoogleDriveLibraryManifest>();
  for (const file of files) {
    const manifest = parseManifestBytes(await client.downloadFile(file.id));
    if (manifest && !manifestsById.has(manifest.id)) {
      manifestsById.set(manifest.id, manifest);
    }
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- 按创建时间倒序返回。
  return [...manifestsById.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveGoogleDriveLibraryManifest(
  manifest: GoogleDriveLibraryManifest,
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): Promise<void> {
  const client = new GoogleDriveHttpClient(tokenProvider, options);
  const payload = new TextEncoder().encode(JSON.stringify(manifest));
  await client.uploadAppDataFile(
    manifestFileName(manifest.id),
    {
      t: 'hb_lib',
      id: manifest.id,
    },
    payload,
  );
}

export async function updateGoogleDriveLibraryManifestName(
  rootId: string,
  name: string,
  tokenProvider: GoogleDriveTokenProvider,
  options?: GoogleDriveTransportOptions,
): Promise<boolean> {
  const trimmed = name.trim();
  if (!trimmed || !isValidGoogleDriveRootId(rootId)) return false;
  const client = new GoogleDriveHttpClient(tokenProvider, options);
  const files = await client.listAppDataFiles(
    `appProperties has { key='t' and value='hb_lib' } and appProperties has { key='id' and value='${escapeDriveQueryString(
      rootId,
    )}' }`,
    10,
    'modifiedTime desc',
  );
  for (const file of files) {
    const manifest = parseManifestBytes(await client.downloadFile(file.id));
    if (!manifest) continue;
    const updatedPayload = new TextEncoder().encode(
      JSON.stringify({
        ...manifest,
        name: trimmed,
      }),
    );
    await client.updateAppDataFile(file.id, updatedPayload);
    return true;
  }
  return false;
}
