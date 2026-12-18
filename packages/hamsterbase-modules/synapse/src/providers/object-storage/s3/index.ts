import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { S3ClientConfig } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import type { ObjectStorage, ObjectStorageGetOptions } from '../index.js';

const PRESIGNED_GET_EXPIRES_IN = 7 * 24 * 60 * 60;
const PRESIGNED_GET_SIGNING_WINDOW_MS = 6 * 24 * 60 * 60 * 1000;
const IMMUTABLE_OBJECT_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export interface S3StorageOptions {
  /** 形如 https://s3.us-east-1.amazonaws.com 或 R2 / MinIO 端点。 */
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
  /** 桶内 key 前缀。 */
  readonly keyPrefix?: string;
  /** 默认 true，保持 Synapse 旧版固定使用 /bucket/key 的行为。 */
  readonly forcePathStyle?: boolean;
  /** PUT、DELETE 和 ListObjectsV2 使用的 HTTP 传输，默认由 AWS SDK 选择。 */
  readonly requestHandler?: S3ClientConfig['requestHandler'];
  /** 预签名对象 GET 使用的 fetch，默认使用全局 fetch。 */
  readonly fetch?: typeof fetch;
  /** AWS SDK 单次操作的最大尝试次数，传 1 可关闭 SDK 内部重试退避。 */
  readonly maxAttempts?: S3ClientConfig['maxAttempts'];
  /** 取消在途与后续请求；支持传入函数以在重建 AbortController 后动态读取。 */
  readonly signal?: AbortSignal | (() => AbortSignal | undefined);
  /** 注入预签名时间（测试用）。 */
  readonly now?: () => Date;
}

function signingDateOf(now: Date): Date {
  return new Date(
    Math.floor(now.getTime() / PRESIGNED_GET_SIGNING_WINDOW_MS) * PRESIGNED_GET_SIGNING_WINDOW_MS,
  );
}

function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  return (error as { readonly $metadata?: { readonly httpStatusCode?: number } }).$metadata
    ?.httpStatusCode;
}

function nameOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const name = (error as { readonly name?: unknown }).name;
  return typeof name === 'string' ? name : undefined;
}

function isMissing(error: unknown): boolean {
  const name = nameOf(error);
  return statusOf(error) === 404 || name === 'NotFound' || name === 'NoSuchKey';
}

class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;
  private readonly fetchImpl: typeof fetch;
  private readonly nowImpl: () => Date;
  private readonly reloadAfterNotFoundKeys = new Set<string>();

  constructor(private readonly options: S3StorageOptions) {
    this.client = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      forcePathStyle: options.forcePathStyle ?? true,
      ...(options.requestHandler === undefined ? {} : { requestHandler: options.requestHandler }),
      ...(options.maxAttempts === undefined ? {} : { maxAttempts: options.maxAttempts }),
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
        ...(options.sessionToken === undefined ? {} : { sessionToken: options.sessionToken }),
      },
    });
    // 浏览器的 Window.fetch 依赖调用 receiver；包装后保留 globalThis receiver。
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.nowImpl = options.now ?? (() => new Date());
  }

  private resolveSignal(): AbortSignal | undefined {
    const signal =
      typeof this.options.signal === 'function' ? this.options.signal() : this.options.signal;
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
    }
    return signal;
  }

  private sendOptions() {
    const abortSignal = this.resolveSignal();
    return abortSignal === undefined ? undefined : { abortSignal };
  }

  private objectKey(key: string): string {
    return `${this.options.keyPrefix ?? ''}${key}`;
  }

  private async signedGetUrl(key: string, fresh: boolean): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.options.bucket,
        Key: this.objectKey(key),
        // The signed override doubles as a nonce, so even a cache that ignores
        // Request.cache cannot match a stale response from an earlier read.
        ResponseCacheControl: fresh
          ? `no-store, synapse-cache-bust=${crypto.randomUUID()}`
          : IMMUTABLE_OBJECT_CACHE_CONTROL,
      }),
      {
        expiresIn: PRESIGNED_GET_EXPIRES_IN,
        signingDate: signingDateOf(this.nowImpl()),
      },
    );
  }

  private static async fail(kind: string, response: Response): Promise<never> {
    const text = await response.text().catch(() => '');
    throw Object.assign(
      new Error(`s3 ${kind} failed with status ${response.status}: ${text.slice(0, 200)}`),
      { status: response.status },
    );
  }

  async get(key: string, options?: ObjectStorageGetOptions): Promise<Uint8Array | undefined> {
    const signal = this.resolveSignal();
    const fresh = options?.fresh === true;
    const reload = !fresh && this.reloadAfterNotFoundKeys.has(key);
    const init: RequestInit | undefined =
      fresh || reload || signal !== undefined
        ? {
            ...(fresh || reload ? { cache: 'reload' as const } : {}),
            ...(signal === undefined ? {} : { signal }),
          }
        : undefined;
    const response = await this.fetchImpl(await this.signedGetUrl(key, fresh), init);
    if (response.status === 404) {
      if (!fresh) {
        this.reloadAfterNotFoundKeys.add(key);
      }
      return undefined;
    }
    if (!response.ok) {
      return S3ObjectStorage.fail('get', response);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!fresh) {
      this.reloadAfterNotFoundKeys.delete(key);
    }
    return bytes;
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.options.bucket,
        Key: this.objectKey(key),
        Body: bytes,
      }),
      this.sendOptions(),
    );
  }

  async delete(key: string): Promise<void> {
    // 共享信号可能携带其他请求的 404。只有本次 DELETE 的结果能说明对象不存在。
    const options = this.sendOptions();
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.options.bucket,
          Key: this.objectKey(key),
        }),
        options,
      );
    } catch (error) {
      if (
        (options?.abortSignal.aborted && error === options.abortSignal.reason) ||
        !isMissing(error)
      ) {
        throw error;
      }
    }
  }

  async readdir(directory: string, namePrefix = ''): Promise<readonly string[]> {
    if (directory !== '' && !directory.endsWith('/')) {
      throw new Error(`invalid object directory: ${directory}`);
    }
    const keyPrefix = this.options.keyPrefix ?? '';
    const fullDirectory = `${keyPrefix}${directory}`;
    const listPrefix = `${fullDirectory}${namePrefix}`;
    const keys: string[] = [];
    const options = this.sendOptions();
    let continuationToken: string | undefined;
    do {
      const output = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.options.bucket,
          Prefix: listPrefix,
          Delimiter: '/',
          ...(continuationToken === undefined ? {} : { ContinuationToken: continuationToken }),
        }),
        options,
      );
      if (options?.abortSignal.aborted) throw options.abortSignal.reason;
      for (const object of output.Contents ?? []) {
        const fullKey = object.Key;
        if (fullKey === undefined || !fullKey.startsWith(fullDirectory)) {
          continue;
        }
        const name = fullKey.slice(fullDirectory.length);
        if (name === '' || name.includes('/')) {
          continue;
        }
        keys.push(fullKey.slice(keyPrefix.length));
      }
      continuationToken = output.IsTruncated === true ? output.NextContinuationToken : undefined;
    } while (continuationToken !== undefined);
    return keys.sort((a, b) => a.localeCompare(b));
  }
}

export interface S3HttpRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Uint8Array;
  readonly reload?: boolean;
  readonly connectTimeout?: number;
  readonly signal?: AbortSignal;
}

export interface S3HttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly bytes: Uint8Array;
}

export type S3HttpRequester = (request: S3HttpRequest) => Promise<S3HttpResponse>;

export type S3TransportOptions = Pick<
  S3StorageOptions,
  'fetch' | 'requestHandler' | 'maxAttempts' | 'signal'
>;

function escapeUri(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function buildQueryString(query: Record<string, string | string[] | null> | undefined): string {
  if (!query) return '';
  const parts: string[] = [];
  for (const key of Object.keys(query).sort()) {
    const value = query[key];
    const encodedKey = escapeUri(key);
    if (Array.isArray(value)) {
      for (const item of value) {
        parts.push(`${encodedKey}=${escapeUri(item)}`);
      }
    } else if (value === null || value === undefined) {
      parts.push(encodedKey);
    } else {
      parts.push(`${encodedKey}=${escapeUri(value)}`);
    }
  }
  return parts.join('&');
}

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  return new Uint8Array(bytes);
}

/**
 * 将宿主提供的自定义 HTTP 请求器适配为 S3StorageOptions 可用的 fetch 与 requestHandler，
 * 用于移动端 WebView 等无法直接用浏览器 fetch 访问 S3 的环境。
 */
export function createS3HttpTransport(
  request: S3HttpRequester,
): Pick<S3StorageOptions, 'fetch' | 'requestHandler'> {
  return {
    fetch: async (input, init) => {
      const req = new Request(input, init);
      // Chromium 105 之前没有 Request.body，不能只靠它判断有无请求体，否则 POST 正文会被丢弃。
      const bytes = new Uint8Array(await req.arrayBuffer());
      const result = await request({
        url: req.url,
        method: req.method,
        headers: Object.fromEntries(req.headers),
        body: bytes.byteLength > 0 || req.body ? bytes : undefined,
        reload: req.cache === 'reload' || req.cache === 'no-store',
        signal: req.signal,
      });
      const empty = req.method === 'HEAD' || [204, 205, 304].includes(result.status);
      return new Response(empty ? null : toArrayBufferView(result.bytes), {
        status: result.status,
        headers: result.headers,
      });
    },
    requestHandler: {
      async handle(
        req: {
          protocol: string;
          hostname: string;
          port?: number;
          path: string;
          query?: Record<string, string | string[] | null>;
          method: string;
          headers: Record<string, string>;
          body?: unknown;
        },
        options?: { requestTimeout?: number; abortSignal?: unknown },
      ) {
        const query = buildQueryString(req.query);
        const port = req.port === undefined ? '' : `:${req.port}`;
        const url = `${req.protocol}//${req.hostname}${port}${req.path}${query ? `?${query}` : ''}`;
        const body =
          req.body == null
            ? undefined
            : ArrayBuffer.isView(req.body)
              ? new Uint8Array(req.body.buffer, req.body.byteOffset, req.body.byteLength)
              : new Uint8Array(await new Response(req.body as BodyInit).arrayBuffer());
        const result = await request({
          url,
          method: req.method,
          headers: req.headers,
          body,
          connectTimeout: options?.requestTimeout,
          signal: options?.abortSignal as AbortSignal | undefined,
        });
        return {
          response: {
            statusCode: result.status,
            headers: { ...result.headers },
            body: new Blob([toArrayBufferView(result.bytes)]).stream(),
          },
        };
      },
      updateHttpClientConfig() {},
      httpHandlerConfigs() {
        return {};
      },
    } as S3ClientConfig['requestHandler'],
  };
}

export function createS3ObjectStorage(options: S3StorageOptions): ObjectStorage {
  return new S3ObjectStorage(options);
}
