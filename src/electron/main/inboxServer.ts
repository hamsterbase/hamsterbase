import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import {
  DEFAULT_INBOX_SERVER_PORT,
  MAX_INBOX_SERVER_PORT,
  MIN_INBOX_SERVER_PORT,
  inboxServerEndpoint,
  isBrowserBlockedPort,
  type InboxServerState,
} from '@/core/inboxServer';
import { InvalidSnapshotContentError } from '@hamsterbase/domain';
import { missing, readJson, writeJson } from '@hamsterbase/library/node';
import type { DirectImportResult } from './importInboxWebpage';

const MAX_BODY_BYTES = 100 * 1024 * 1024;
const MAX_CONCURRENT_UPLOADS = 4;
const MAX_INFLIGHT_BYTES = 128 * 1024 * 1024;
const MAX_SERVER_CONNECTIONS = 32;
const MAX_PORT_ATTEMPTS = 32;
const ALLOWED_METHODS = 'HEAD, POST, PUT, OPTIONS';
const ALLOWED_CORS_HEADERS =
  'Authorization, Content-Type, Content-Disposition, X-Filename, X-Inbox-Token, X-Library-Scope';
const EXTENSION_ORIGIN_PATTERN =
  /^(?:chrome-extension|moz-extension|safari-web-extension|safari-extension):\/\/[^\s/]+$/i;

const configSchema = z.object({
  version: z.literal(1),
  enabled: z.boolean(),
  port: z.number().int().min(MIN_INBOX_SERVER_PORT).max(MAX_INBOX_SERVER_PORT),
  token: z.string().min(16),
});

type InboxServerConfig = z.infer<typeof configSchema>;

export class InboxLibraryClosedError extends Error {
  constructor() {
    super(localize('folder.error.libraryClosed'));
  }
}

export interface InboxServerTarget {
  importSnapshot(
    fileName: string,
    bytes: Uint8Array<ArrayBuffer>,
    fallbackUrl?: string,
  ): Promise<DirectImportResult>;
}

export type InboxTargetResolution =
  | { readonly kind: 'ok'; readonly target: InboxServerTarget }
  | { readonly kind: 'missing' }
  | { readonly kind: 'no-open-library' }
  | { readonly kind: 'ambiguous' };

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function tokensEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  return timingSafeEqual(sha256(candidate), sha256(expected));
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isAllowedHost(hostHeader: string | undefined, port: number): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.trim().toLowerCase();
  return host === `127.0.0.1:${port}` || host === `localhost:${port}` || host === `[::1]:${port}`;
}

function allowedExtensionOrigin(originHeader: string | undefined): string | undefined {
  if (!originHeader) return undefined;
  const origin = originHeader.trim();
  return EXTENSION_ORIGIN_PATTERN.test(origin) ? origin : undefined;
}

function isAllowedOrigin(originHeader: string | undefined, port: number): boolean {
  if (!originHeader) return true;
  const origin = originHeader.trim();
  if (EXTENSION_ORIGIN_PATTERN.test(origin)) return true;
  const lower = origin.toLowerCase();
  return (
    lower === `http://127.0.0.1:${port}` ||
    lower === `http://localhost:${port}` ||
    lower === `http://[::1]:${port}`
  );
}

function extractAuthCandidates(req: IncomingMessage): string[] {
  const candidates: string[] = [];
  const headerToken = firstHeader(req.headers['x-inbox-token'])?.trim();
  if (headerToken) candidates.push(headerToken);

  const auth = firstHeader(req.headers.authorization)?.trim();
  if (!auth) return candidates;

  const space = auth.indexOf(' ');
  if (space === -1) {
    candidates.push(auth);
    return candidates;
  }

  const scheme = auth.slice(0, space).toLowerCase();
  const credential = auth.slice(space + 1).trim();
  if (!credential) return candidates;

  if (scheme === 'bearer' || scheme === 'token') {
    candidates.push(credential);
  } else if (scheme === 'basic') {
    try {
      const decoded = Buffer.from(credential, 'base64').toString('utf8');
      const colon = decoded.indexOf(':');
      if (colon === -1) {
        if (decoded) candidates.push(decoded);
      } else {
        const user = decoded.slice(0, colon);
        const password = decoded.slice(colon + 1);
        if (password) candidates.push(password);
        else if (user) candidates.push(user);
      }
    } catch {
      // 忽略无效的 Basic 凭据，交由后续鉴权失败处理。
    }
  } else {
    candidates.push(auth);
  }
  return candidates;
}

function verifyRequestToken(req: IncomingMessage, expectedToken: string): boolean {
  for (const candidate of extractAuthCandidates(req)) {
    if (tokensEqual(candidate, expectedToken)) return true;
  }
  return false;
}

interface ParsedRoute {
  readonly scope?: string;
  readonly pathFileName?: string;
}

function parseInboxRoute(req: IncomingMessage): ParsedRoute {
  let url: URL;
  try {
    url = new URL(req.url ?? '/', 'http://127.0.0.1');
  } catch {
    throw new HttpError(400, 'Invalid request URL');
  }

  if (/(?:%2f|%5c|%00|\\)/i.test(url.pathname)) {
    throw new HttpError(400, 'Invalid path characters');
  }

  const rawSegments = url.pathname.split('/').filter(Boolean);
  const segments: string[] = [];
  for (const segment of rawSegments) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      throw new HttpError(400, 'Invalid URL encoding');
    }
    if (!decoded || decoded === '.' || decoded === '..' || /[/\\\0]/.test(decoded)) {
      throw new HttpError(400, 'Invalid path segment');
    }
    segments.push(decoded);
  }

  if (segments[0] !== 'inbox') throw new HttpError(404, 'Not found');

  let pathScope: string | undefined;
  let pathFileName: string | undefined;
  if (segments.length === 1) {
    // /inbox
  } else if (segments[1] === 'libraries') {
    if (segments.length === 3) {
      pathScope = segments[2];
    } else if (segments.length >= 4) {
      pathScope = segments[2];
      pathFileName = segments.at(-1);
    } else {
      throw new HttpError(404, 'Not found');
    }
  } else {
    // 兼容带子目录路径的客户端（如 WebDAV 子目录模板），已校验各路径段安全后取最后一段作为文件名。
    pathFileName = segments.at(-1);
  }

  const queryScope = url.searchParams.get('library')?.trim() || undefined;
  const headerScope = firstHeader(req.headers['x-library-scope'])?.trim() || undefined;
  const scopes = [pathScope, queryScope, headerScope].filter(
    (value): value is string => value !== undefined,
  );
  if (scopes.some((value) => value !== scopes[0])) {
    throw new HttpError(400, 'Conflicting library scope parameters');
  }

  return { scope: scopes[0], pathFileName };
}

function parseContentDispositionFileName(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const extended = /filename\*\s*=\s*(?:utf-8''|)([^;]+)/i.exec(header);
  if (extended?.[1]) {
    const raw = extended[1].trim().replace(/^"|"$/g, '');
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  const quoted = /filename\s*=\s*"((?:\\.|[^"\\])*)"/i.exec(header);
  if (quoted?.[1]) return quoted[1].replace(/\\(.)/g, '$1');
  const plain = /filename\s*=\s*([^;\s]+)/i.exec(header);
  return plain?.[1];
}

function parseMediaType(contentType: string | undefined): string | undefined {
  if (!contentType) return undefined;
  return contentType.split(';', 1)[0]?.trim().toLowerCase() || undefined;
}

function extensionFromMediaType(mediaType: string | undefined): string | undefined {
  switch (mediaType) {
    case 'text/html':
    case 'application/xhtml+xml':
      return '.html';
    case 'multipart/related':
    case 'message/rfc822':
    case 'application/x-mimearchive':
      return '.mhtml';
    case 'application/x-webarchive':
      return '.webarchive';
    default:
      return undefined;
  }
}

function canonicalExtension(rawExtension: string): string | undefined {
  switch (rawExtension.toLowerCase()) {
    case '.html':
    case '.htm':
      return '.html';
    case '.mhtml':
    case '.mht':
      return '.mhtml';
    case '.webarchive':
      return '.webarchive';
    default:
      return undefined;
  }
}

function normalizeSnapshotName(rawName: string | undefined, mediaType: string | undefined): string {
  const unsupported = 'Unsupported file type. Supported formats: .html, .mhtml, .webarchive';
  const trimmed = rawName?.trim();
  if (trimmed) {
    const base = trimmed
      .replace(/^.*[/\\]/, '')
      .replace(/^\.+/, '')
      .trim();
    const dot = base.lastIndexOf('.');
    if (dot > 0) {
      const ext = canonicalExtension(base.slice(dot));
      if (!ext) throw new HttpError(415, unsupported);
      const stem =
        Array.from(
          base
            .slice(0, dot)
            .replace(/[/\\:*?"<>|\p{Cc}]+/gu, ' ')
            .trim(),
        )
          .slice(0, 120)
          .join('')
          .trimEnd() || `inbox-${Date.now()}`;
      return stem + ext;
    }
    const ext = extensionFromMediaType(mediaType);
    if (!ext) throw new HttpError(415, unsupported);
    const stem =
      Array.from(base.replace(/[/\\:*?"<>|\p{Cc}]+/gu, ' ').trim())
        .slice(0, 120)
        .join('')
        .trimEnd() || `inbox-${Date.now()}`;
    return stem + ext;
  }

  const ext = extensionFromMediaType(mediaType);
  if (!ext) throw new HttpError(415, unsupported);
  return `inbox-${Date.now()}${ext}`;
}

function parseOptionalHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = URL.parse(trimmed);
  if (parsed?.protocol === 'http:' || parsed?.protocol === 'https:') {
    return parsed.href;
  }
  return undefined;
}

function assertSupportedContentEncoding(req: IncomingMessage) {
  const encoding = firstHeader(req.headers['content-encoding'])?.trim().toLowerCase();
  if (encoding && encoding !== 'identity') {
    throw new HttpError(415, 'Unsupported Content-Encoding');
  }
}

interface UploadLease {
  reserve(bytes: number): void;
  release(): void;
}

async function readRequestBody(req: IncomingMessage, lease: UploadLease): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const rawChunk of req) {
    const chunk = typeof rawChunk === 'string' ? Buffer.from(rawChunk) : (rawChunk as Buffer);
    if (chunk.byteLength === 0) continue;
    total += chunk.byteLength;
    if (total > MAX_BODY_BYTES) {
      req.pause();
      throw new HttpError(413, 'Request body is too large', { Connection: 'close' });
    }
    lease.reserve(chunk.byteLength);
    chunks.push(chunk);
  }
  if (!req.complete) throw new HttpError(400, 'Request aborted');
  return Buffer.concat(chunks, total);
}

async function extractUpload(
  req: IncomingMessage,
  method: 'POST' | 'PUT',
  body: Buffer,
  pathFileName: string | undefined,
): Promise<{
  readonly fileName: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly fallbackUrl?: string;
}> {
  const rawContentType = firstHeader(req.headers['content-type']);
  const mediaType = parseMediaType(rawContentType);
  const headerFileName =
    firstHeader(req.headers['x-filename'])?.trim() ||
    parseContentDispositionFileName(firstHeader(req.headers['content-disposition']));

  if (mediaType === 'multipart/form-data') {
    if (method === 'PUT') {
      throw new HttpError(400, 'PUT requires a raw file payload; use POST for multipart/form-data');
    }
    let form: FormData;
    try {
      form = await new Response(new Uint8Array(body), {
        headers: { 'content-type': rawContentType! },
      }).formData();
    } catch {
      throw new HttpError(400, 'Invalid multipart/form-data payload');
    }

    // 仅从真实文件字段中选取（避免名为 file 的普通文本字段挤掉真正的上传文件）。
    let file: File | undefined;
    for (const [fieldName, value] of form.entries()) {
      if (!(value instanceof File)) continue;
      if (fieldName === 'file') {
        file = value;
        break;
      }
      file ??= value;
    }

    if (!file) throw new HttpError(400, 'Missing file field in multipart form data');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength === 0) throw new HttpError(400, 'Uploaded file is empty');

    const partName = file.name && file.name !== 'blob' ? file.name : undefined;
    const fileName = normalizeSnapshotName(
      partName || pathFileName || headerFileName,
      parseMediaType(file.type),
    );
    const fallbackUrl = parseOptionalHttpUrl(form.get('url'));
    return { fileName, bytes, fallbackUrl };
  }

  if (body.byteLength === 0) throw new HttpError(400, 'Empty request body');
  const bytes = new Uint8Array(body.byteLength);
  bytes.set(body);
  const rawName = method === 'PUT' ? pathFileName : pathFileName || headerFileName;
  const fileName = normalizeSnapshotName(rawName, mediaType);
  return { fileName, bytes };
}

function createListenError(error: unknown, port: number): Error {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'EADDRINUSE') {
    return new Error(localize('inboxServer.error.portInUse', { port: String(port) }), {
      cause: error,
    });
  }
  if (code === 'EACCES') {
    return new Error(localize('inboxServer.error.permissionDenied', { port: String(port) }), {
      cause: error,
    });
  }
  return error instanceof Error
    ? error
    : new Error(localize('inboxServer.error.listenFailed', { message: errorMessage(error) }), {
        cause: error,
      });
}

function candidatePorts(startPort: number): number[] {
  const ports: number[] = [];
  for (
    let port = Math.max(MIN_INBOX_SERVER_PORT, startPort);
    port <= MAX_INBOX_SERVER_PORT && ports.length < MAX_PORT_ATTEMPTS;
    port++
  ) {
    if (!isBrowserBlockedPort(port)) ports.push(port);
  }
  return ports;
}

/** 桌面端本地收件箱 HTTP 服务：接收外部工具上传的合法快照并直接去重导入资料库。 */
export class InboxServer {
  private readonly configFile: string;
  private config: InboxServerConfig = {
    version: 1,
    enabled: false,
    port: DEFAULT_INBOX_SERVER_PORT,
    token: generateToken(),
  };
  private configLoadFailed = false;
  private server?: Server;
  private listeningPort?: number;
  private status: InboxServerState['status'] = 'stopped';
  private error?: string;
  private closed = false;
  private suspended = false;
  private activeUploads = 0;
  private inflightBytes = 0;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(
    userData: string,
    private readonly resolveTarget: (scope?: string) => InboxTargetResolution,
    private readonly onStateChange: (state: InboxServerState) => void,
  ) {
    this.configFile = path.join(userData, 'inbox-server.json');
  }

  get state(): InboxServerState {
    const port = this.listeningPort ?? this.config.port;
    return {
      enabled: this.config.enabled,
      port,
      token: this.config.token,
      status: this.status,
      endpoint: inboxServerEndpoint(port),
      ...(this.error ? { error: this.error } : {}),
    };
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.pending.catch(() => undefined).then(operation);
    this.pending = next.catch(() => undefined);
    return next;
  }

  private emit() {
    if (!this.closed) this.onStateChange(this.state);
  }

  start(): Promise<InboxServerState> {
    return this.enqueue(async () => {
      if (this.closed) return this.state;
      await this.loadConfig();
      if (this.config.enabled && !this.suspended && !this.configLoadFailed) {
        await this.startListening();
      }
      this.emit();
      return this.state;
    });
  }

  setEnabled(enabled: boolean): Promise<InboxServerState> {
    return this.enqueue(async () => {
      if (typeof enabled !== 'boolean') {
        throw new TypeError(localize('inboxServer.error.invalidEnabled'));
      }
      if (this.closed || this.suspended) return this.state;

      // 配置读取失败时先重新尝试加载原文件，避免用回退默认值覆盖用户的原端口与原令牌。
      if (this.configLoadFailed) {
        await this.loadConfig();
        if (this.configLoadFailed) {
          this.emit();
          return this.state;
        }
        if (!enabled) {
          if (this.config.enabled) await this.startListening();
          this.emit();
          return this.state;
        }
      }

      const next: InboxServerConfig = { ...this.config, enabled };
      await writeJson(this.configFile, next);
      this.config = next;
      if (enabled) {
        if (this.status !== 'running') {
          await this.stopListening();
          await this.startListening();
        }
      } else {
        await this.stopListening();
        this.status = 'stopped';
        this.error = undefined;
      }
      this.emit();
      return this.state;
    });
  }

  regenerateToken(): Promise<InboxServerState> {
    return this.enqueue(async () => {
      if (this.closed || this.suspended || this.configLoadFailed) return this.state;
      const next: InboxServerConfig = { ...this.config, token: generateToken() };
      await writeJson(this.configFile, next);
      this.config = next;
      this.emit();
      return this.state;
    });
  }

  /** 退出准备阶段暂停监听；仅当本次确实暂停了运行中的服务时返回 true，供失败回滚判断。 */
  suspend(): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.closed || this.suspended) return false;
      this.suspended = true;
      await this.stopListening();
      this.status = 'stopped';
      this.error = undefined;
      this.emit();
      return true;
    });
  }

  resume(): Promise<void> {
    return this.enqueue(async () => {
      if (this.closed || !this.suspended) return;
      this.suspended = false;
      if (this.config.enabled && !this.configLoadFailed && !this.server) {
        await this.startListening();
      }
      this.emit();
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.enqueue(async () => {
      await this.stopListening();
      this.status = 'stopped';
      this.error = undefined;
    });
  }

  private async loadConfig() {
    try {
      this.config = configSchema.parse(await readJson(this.configFile));
      this.configLoadFailed = false;
      this.status = 'stopped';
      this.error = undefined;
    } catch (error) {
      if (missing(error)) {
        this.config = {
          version: 1,
          enabled: false,
          port: DEFAULT_INBOX_SERVER_PORT,
          token: generateToken(),
        };
        this.configLoadFailed = false;
        this.status = 'stopped';
        this.error = undefined;
        return;
      }
      console.error(error);
      this.configLoadFailed = true;
      this.status = 'error';
      this.error = errorMessage(error);
    }
  }

  private async bindPort(
    port: number,
  ): Promise<{ readonly server: Server; readonly port: number }> {
    let boundPort = port;
    const server = createServer((req, res) => {
      void this.handleRequest(req, res, boundPort).catch((error) => {
        console.error(error);
        this.sendJson(res, 500, { error: 'Internal server error' });
      });
    });
    server.maxConnections = MAX_SERVER_CONNECTIONS;
    server.headersTimeout = 15_000;
    server.requestTimeout = 60_000;
    server.keepAliveTimeout = 5_000;

    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
          server.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, '127.0.0.1');
      });
    } catch (error) {
      server.close();
      throw error;
    }

    const address = server.address();
    boundPort = typeof address === 'object' && address ? address.port : port;
    server.on('error', (error) => {
      console.error(error);
    });
    return { server, port: boundPort };
  }

  /** 从已持久化端口起步，若遇端口占用则依次 +1 顺延，成功后记住新端口保持稳定。 */
  private async startListening() {
    const ports = candidatePorts(this.config.port);
    let lastError: unknown;
    let lastPort = this.config.port;

    for (const port of ports) {
      lastPort = port;
      try {
        const started = await this.bindPort(port);
        this.server = started.server;
        this.listeningPort = started.port;
        this.status = 'running';
        this.error = undefined;
        if (started.port !== this.config.port) {
          const next: InboxServerConfig = { ...this.config, port: started.port };
          this.config = next;
          await writeJson(this.configFile, next).catch(console.error);
        }
        return;
      } catch (error) {
        lastError = error;
        const code = (error as NodeJS.ErrnoException)?.code;
        const retryable =
          code === 'EADDRINUSE' || (process.platform === 'win32' && code === 'EACCES');
        if (!retryable) break;
      }
    }

    this.server = undefined;
    this.listeningPort = undefined;
    this.status = 'error';
    this.error = createListenError(lastError, lastPort).message;
  }

  private async stopListening() {
    const server = this.server;
    this.server = undefined;
    this.listeningPort = undefined;
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  private acquireUploadLease(declaredLength: number | undefined): UploadLease {
    const knownLength =
      declaredLength !== undefined && Number.isFinite(declaredLength) && declaredLength >= 0
        ? declaredLength
        : undefined;
    if (knownLength !== undefined) {
      if (knownLength > MAX_BODY_BYTES) {
        throw new HttpError(413, 'Request body is too large', { Connection: 'close' });
      }
      if (this.inflightBytes + knownLength > MAX_INFLIGHT_BYTES) {
        throw new HttpError(429, 'Server busy', { 'Retry-After': '1', Connection: 'close' });
      }
    }
    if (this.activeUploads >= MAX_CONCURRENT_UPLOADS) {
      throw new HttpError(429, 'Too many concurrent uploads', {
        'Retry-After': '1',
        Connection: 'close',
      });
    }

    this.activeUploads++;
    let reserved = 0;
    if (knownLength !== undefined) {
      this.inflightBytes += knownLength;
      reserved = knownLength;
    }
    let received = 0;
    let released = false;

    return {
      reserve: (bytes: number) => {
        received += bytes;
        if (received <= reserved) return;
        const delta = received - reserved;
        if (this.inflightBytes + delta > MAX_INFLIGHT_BYTES) {
          throw new HttpError(429, 'Server busy', { 'Retry-After': '1', Connection: 'close' });
        }
        this.inflightBytes += delta;
        reserved += delta;
      },
      release: () => {
        if (released) return;
        released = true;
        this.activeUploads = Math.max(0, this.activeUploads - 1);
        this.inflightBytes = Math.max(0, this.inflightBytes - reserved);
      },
    };
  }

  private applyCommonHeaders(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const origin = allowedExtensionOrigin(firstHeader(req.headers.origin));
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      if (firstHeader(req.headers['access-control-request-private-network']) === 'true') {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
    }
  }

  private sendJson(
    res: ServerResponse,
    status: number,
    payload: Record<string, unknown>,
    extraHeaders?: Record<string, string>,
    omitBody = false,
  ) {
    if (res.writableEnded) return;
    if (extraHeaders) {
      for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
    }
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(omitBody ? undefined : JSON.stringify(payload));
  }

  private unwrapTarget(resolution: InboxTargetResolution): InboxServerTarget {
    switch (resolution.kind) {
      case 'ok':
        return resolution.target;
      case 'missing':
        throw new HttpError(404, 'Target library is not open');
      case 'no-open-library':
        throw new HttpError(409, 'No library is currently open');
      case 'ambiguous':
        throw new HttpError(409, 'Multiple open copies match the requested library scope');
    }
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse, activePort: number) {
    this.applyCommonHeaders(req, res);
    const method = (req.method ?? 'GET').toUpperCase();
    const isHead = method === 'HEAD';

    if (!isAllowedHost(firstHeader(req.headers.host), activePort)) {
      this.sendJson(res, 403, { error: 'Forbidden host' }, undefined, isHead);
      return;
    }

    if (!isAllowedOrigin(firstHeader(req.headers.origin), activePort)) {
      this.sendJson(res, 403, { error: 'Forbidden origin' }, undefined, isHead);
      return;
    }

    if (method === 'OPTIONS') {
      try {
        parseInboxRoute(req);
      } catch (error) {
        if (error instanceof HttpError) {
          this.sendJson(res, error.status, { error: error.message }, error.headers);
          return;
        }
        throw error;
      }
      res.setHeader('Allow', ALLOWED_METHODS);
      if (allowedExtensionOrigin(firstHeader(req.headers.origin))) {
        res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
        res.setHeader('Access-Control-Allow-Headers', ALLOWED_CORS_HEADERS);
        res.setHeader('Access-Control-Max-Age', '600');
      }
      res.statusCode = 204;
      res.end();
      return;
    }

    if (!verifyRequestToken(req, this.config.token)) {
      this.sendJson(
        res,
        401,
        { error: 'Unauthorized' },
        { 'WWW-Authenticate': 'Bearer realm="HamsterBase Inbox", Basic realm="HamsterBase Inbox"' },
        isHead,
      );
      return;
    }

    try {
      const route = parseInboxRoute(req);
      if (method !== 'HEAD' && method !== 'POST' && method !== 'PUT') {
        throw new HttpError(405, 'Method not allowed', { Allow: ALLOWED_METHODS });
      }

      // 在请求开始时固定目标资料库会话，避免上传期间切换焦点窗口导致跨库导入。
      const target = this.unwrapTarget(this.resolveTarget(route.scope));

      if (method === 'HEAD') {
        if (!route.pathFileName) {
          res.statusCode = 200;
          res.end();
          return;
        }
        normalizeSnapshotName(
          route.pathFileName,
          parseMediaType(firstHeader(req.headers['content-type'])),
        );
        // 直接入库按内容哈希去重，不占用文件名，返回 404 引导 WebDAV 客户端直接 PUT。
        res.statusCode = 404;
        res.end();
        return;
      }

      if (method === 'PUT' && !route.pathFileName) {
        throw new HttpError(400, 'PUT requires a filename in the request path');
      }

      assertSupportedContentEncoding(req);
      const rawLength = firstHeader(req.headers['content-length']);
      const declaredLength = rawLength !== undefined ? Number(rawLength) : undefined;
      const lease = this.acquireUploadLease(declaredLength);

      try {
        const body = await readRequestBody(req, lease);
        const upload = await extractUpload(req, method, body, route.pathFileName);
        const result = await target.importSnapshot(
          upload.fileName,
          upload.bytes,
          upload.fallbackUrl,
        );
        this.sendJson(res, result.status === 'imported' ? 201 : 200, {
          ok: true,
          status: result.status,
          id: result.id,
        });
      } finally {
        lease.release();
      }
    } catch (error) {
      if (error instanceof InboxLibraryClosedError) {
        this.sendJson(res, 409, { error: 'Target library was closed' }, undefined, isHead);
        return;
      }
      if (error instanceof InvalidSnapshotContentError) {
        this.sendJson(res, 422, { error: error.message }, undefined, isHead);
        return;
      }
      if (error instanceof HttpError) {
        this.sendJson(res, error.status, { error: error.message }, error.headers, isHead);
        return;
      }
      throw error;
    }
  }
}
