import { localize } from '@/base/locales/nls';
import { randomUuid } from '@/base/utils/randomUuid';
import {
  displayAnnotationColor,
  type WebpageAnnotationColor,
  webpageAnnotationColors,
} from '@/base/webpage-annotations/webpageAnnotations';
import type { WebpageAnnotation, WebpageSnapshotFormat } from './documentModels';
import { parseHttpUrl } from './webpageUrl';

export const DEFAULT_HAMSTERBASE_PAGE_SIZE = 1000;
export const MAX_HAMSTERBASE_LIST_PAGES = 10_000;

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i;
const LEGACY_BOOKMARK_COMMENT_PATTERN = /<!--\s*Hamsterbase_bookmark_link:\s*(.+?)\s*-->/i;
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = createBase64Lookup();

function createBase64Lookup(): Uint8Array {
  const table = new Uint8Array(128).fill(255);
  for (let index = 0; index < BASE64_ALPHABET.length; index += 1) {
    table[BASE64_ALPHABET.charCodeAt(index)] = index;
  }
  return table;
}

export interface HamsterbaseCredentials {
  readonly baseUrl: string;
  readonly apiKey: string;
}

export interface HamsterbaseHighlight {
  readonly highlightId?: string;
  readonly type?: number;
  readonly marker?: {
    readonly meta?: {
      readonly textBefore?: string;
      readonly textAfter?: string;
    };
  };
  readonly text?: string;
  readonly note?: string;
  readonly color?: string;
  readonly editTime?: number;
  readonly createTime?: number;
  readonly createdAt?: number;
  readonly updateTime?: number;
  readonly updatedAt?: number;
}

export interface HamsterbaseWebpageItem {
  readonly id: string;
  readonly title?: string;
  readonly excerpt?: string;
  readonly liked?: boolean;
  readonly link?: string;
  readonly ext?: string;
  readonly size?: number;
  readonly read?: boolean;
  readonly annotateCount?: number;
  readonly labels?: readonly string[];
  readonly tags?: readonly string[];
  readonly highlights?: readonly HamsterbaseHighlight[];
  readonly firstAddTime?: number;
  readonly createTime?: number;
}

export interface HamsterbaseRequestOptions {
  readonly signal?: AbortSignal;
  readonly fetch?: typeof globalThis.fetch;
}

export interface ListHamsterbaseWebpagesPageOptions extends HamsterbaseRequestOptions {
  readonly pageSize?: number;
}

interface HamsterbaseApiEnvelope {
  readonly success?: unknown;
  readonly data?: unknown;
  readonly errorCode?: unknown;
  readonly errorMessage?: unknown;
  readonly error?: unknown;
  readonly message?: unknown;
}

/** 判断字符串是否为 64 位十六进制 SHA-256 哈希。 */
export function isSha256Hex(value: string): boolean {
  return SHA256_HEX_PATTERN.test(value);
}

/** 校验并规范化旧版 HamsterBase 服务地址，自动去掉末尾斜杠与多余的 /public/api/v1 前缀。 */
export function normalizeHamsterbaseUrl(raw: string): string {
  const normalized = parseHttpUrl(raw);
  if (!normalized) {
    throw new Error(localize('hamsterbaseImport.invalidUrl'));
  }
  const url = new URL(normalized);
  url.search = '';
  url.hash = '';
  let pathname = url.pathname.replace(/\/+$/, '');
  pathname = pathname.replace(/\/public\/api\/v1$/i, '');
  return `${url.origin}${pathname}`;
}

/** 规范化 API Key，去掉首尾空白与误粘贴的 Bearer 前缀。 */
export function normalizeHamsterbaseApiKey(raw: string): string {
  const trimmed = raw
    .trim()
    .replace(/^Bearer\s+/i, '')
    .trim();
  if (!trimmed) {
    throw new Error(localize('hamsterbaseImport.missingApiKey'));
  }
  return trimmed;
}

/** 将旧版 HamsterBase 的 ext 字段映射到当前支持的快照格式。 */
export function parseHamsterbaseExt(ext: unknown): WebpageSnapshotFormat | undefined {
  if (typeof ext !== 'string') return undefined;
  switch (ext.trim().toLowerCase()) {
    case 'html':
    case 'htm':
      return 'html';
    case 'mhtml':
    case 'mht':
      return 'mhtml';
    case 'webarchive':
      return 'webarchive';
    default:
      return undefined;
  }
}

/**
 * 规范化旧版 HamsterBase 时间戳（兼容毫秒与秒级时间戳）。
 * 旧版解析器在缺少快照时间时曾误写入 `stat.birthtime.getDate()`（1–31 的日期号），此处过滤该异常值。
 */
export function normalizeHamsterbaseTimestamp(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 31) return undefined;
  return value < 1e11 ? Math.round(value * 1000) : Math.round(value);
}

/** 合并旧版 `labels` 与 `tags` 字段并去重。 */
export function collectHamsterbaseTags(
  ...sources: readonly (readonly string[] | undefined)[]
): readonly string[] {
  const tags = new Set<string>();
  for (const list of sources) {
    if (!list) continue;
    for (const item of list) {
      const trimmed = item.trim();
      if (trimmed) tags.add(trimmed);
    }
  }
  return [...tags];
}

/** 快速预检旧版纯书签占位 HTML 中是否包含 `Hamsterbase_bookmark_link` 注释及其有效 URL。 */
export function extractLegacyBookmarkUrl(bytes: Uint8Array): string | undefined {
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.byteLength, 16_384)));
  const match = LEGACY_BOOKMARK_COMMENT_PATTERN.exec(head);
  if (!match?.[1]) return undefined;
  return parseHttpUrl(match[1]);
}

/** 将旧版 HamsterBase 批注转换为当前资料库的 WebpageAnnotation 结构。 */
export function mapHamsterbaseHighlights(
  highlights: readonly HamsterbaseHighlight[] | undefined,
  fallbackTimestamp: number,
): readonly WebpageAnnotation[] {
  if (!Array.isArray(highlights) || highlights.length === 0) return [];
  const results: WebpageAnnotation[] = [];
  const seenIds = new Set<string>();
  for (const item of highlights) {
    if (!item || typeof item !== 'object') continue;
    const text = typeof item.text === 'string' ? item.text : '';
    if (!text) continue;
    const rawId =
      typeof item.highlightId === 'string' && item.highlightId.trim()
        ? item.highlightId.trim()
        : randomUuid();
    const id = seenIds.has(rawId) ? randomUuid() : rawId;
    seenIds.add(id);
    const editTime = normalizeHamsterbaseTimestamp(item.editTime);
    const createdAt =
      normalizeHamsterbaseTimestamp(item.createTime) ??
      normalizeHamsterbaseTimestamp(item.createdAt) ??
      editTime ??
      fallbackTimestamp;
    const updatedAt =
      editTime ??
      normalizeHamsterbaseTimestamp(item.updateTime) ??
      normalizeHamsterbaseTimestamp(item.updatedAt) ??
      createdAt;
    const color: WebpageAnnotationColor =
      typeof item.color === 'string' &&
      (webpageAnnotationColors as readonly string[]).includes(item.color)
        ? displayAnnotationColor(item.color)
        : 'yellow';
    results.push({
      id,
      before: typeof item.marker?.meta?.textBefore === 'string' ? item.marker.meta.textBefore : '',
      text,
      after: typeof item.marker?.meta?.textAfter === 'string' ? item.marker.meta.textAfter : '',
      color,
      note: typeof item.note === 'string' ? item.note : '',
      createdAt,
      updatedAt,
    });
  }
  return results;
}

/** 安全解码 Base64 字符串为原始字节，支持空白字符与 URL-safe 变体，不依赖递归调用栈。 */
export function decodeBase64Bytes(input: string): Uint8Array<ArrayBuffer> {
  const cleaned = input.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (cleaned.length === 0) return new Uint8Array(0);
  const remainder = cleaned.length % 4;
  if (remainder === 1) {
    throw new Error(localize('hamsterbaseImport.invalidContent'));
  }
  const padded = remainder === 0 ? cleaned : cleaned + '='.repeat(4 - remainder);
  let padding = 0;
  if (padded.endsWith('==')) padding = 2;
  else if (padded.endsWith('=')) padding = 1;

  const byteLength = (padded.length / 4) * 3 - padding;
  const output = new Uint8Array(new ArrayBuffer(byteLength));
  let outIndex = 0;

  for (let index = 0; index < padded.length; index += 4) {
    const c1 = padded.charCodeAt(index);
    const c2 = padded.charCodeAt(index + 1);
    const c3 = padded.charCodeAt(index + 2);
    const c4 = padded.charCodeAt(index + 3);

    const v1 = c1 < 128 ? BASE64_LOOKUP[c1]! : 255;
    const v2 = c2 < 128 ? BASE64_LOOKUP[c2]! : 255;
    const isPad3 = c3 === 61;
    const isPad4 = c4 === 61;
    const v3 = isPad3 ? 0 : c3 < 128 ? BASE64_LOOKUP[c3]! : 255;
    const v4 = isPad4 ? 0 : c4 < 128 ? BASE64_LOOKUP[c4]! : 255;

    if (
      v1 === 255 ||
      v2 === 255 ||
      v3 === 255 ||
      v4 === 255 ||
      (isPad3 && !isPad4) ||
      ((isPad3 || isPad4) && index + 4 !== padded.length)
    ) {
      throw new Error(localize('hamsterbaseImport.invalidContent'));
    }

    const triple = (v1 << 18) | (v2 << 12) | (v3 << 6) | v4;
    if (outIndex < byteLength) output[outIndex++] = (triple >> 16) & 0xff;
    if (outIndex < byteLength) output[outIndex++] = (triple >> 8) & 0xff;
    if (outIndex < byteLength) output[outIndex++] = triple & 0xff;
  }

  return output;
}

/** 按页拉取旧版 HamsterBase 资料库中的一页网页列表。 */
export async function listHamsterbaseWebpagesPage(
  credentials: HamsterbaseCredentials,
  page: number,
  options: ListHamsterbaseWebpagesPageOptions = {},
): Promise<readonly HamsterbaseWebpageItem[]> {
  const baseUrl = normalizeHamsterbaseUrl(credentials.baseUrl);
  const apiKey = normalizeHamsterbaseApiKey(credentials.apiKey);
  const pageSize = options.pageSize ?? DEFAULT_HAMSTERBASE_PAGE_SIZE;
  const query = new URLSearchParams({
    per_page: String(pageSize),
    page: String(page),
    sort: 'first_add_time_asc',
  });
  const endpoint = `${baseUrl}/public/api/v1/webpages?${query.toString()}`;
  const response = await requestHamsterbase(endpoint, apiKey, options);
  const payload = await parseJsonResponse(response);
  return extractWebpageList(payload);
}

/** 拉取单篇旧版网页详情（包含完整的 `highlights` 批注与 `labels` 标签）。 */
export async function fetchHamsterbaseWebpageDetail(
  credentials: HamsterbaseCredentials,
  webpageId: string,
  options: HamsterbaseRequestOptions = {},
): Promise<HamsterbaseWebpageItem> {
  const baseUrl = normalizeHamsterbaseUrl(credentials.baseUrl);
  const apiKey = normalizeHamsterbaseApiKey(credentials.apiKey);
  const endpoint = `${baseUrl}/public/api/v1/webpages/${encodeURIComponent(webpageId)}`;
  const response = await requestHamsterbase(endpoint, apiKey, options);
  const payload = await parseJsonResponse(response);
  const parsed = parseWebpageRecord(payload);
  if (!parsed) {
    throw new Error(localize('hamsterbaseImport.invalidResponse'));
  }
  return parsed;
}

/**
 * 获取指定网页的 Base64 原始快照字节。
 * 严格校验响应格式，避免反向代理返回的 HTTP 200 HTML 登录页或错误页被当成原始快照导入。
 */
export async function fetchHamsterbaseWebpageContent(
  credentials: HamsterbaseCredentials,
  webpageId: string,
  options: HamsterbaseRequestOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const baseUrl = normalizeHamsterbaseUrl(credentials.baseUrl);
  const apiKey = normalizeHamsterbaseApiKey(credentials.apiKey);
  const endpoint = `${baseUrl}/public/api/v1/webpages/${encodeURIComponent(webpageId)}/content`;
  const response = await requestHamsterbase(endpoint, apiKey, options);
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (contentType.includes('application/json')) {
    const payload = await parseJsonResponse(response);
    return decodeContentPayload(payload);
  }

  if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
    throw new Error(localize('hamsterbaseImport.invalidContent'));
  }

  const text = (await response.text()).trim();
  if (!text) {
    throw new Error(localize('hamsterbaseImport.invalidContent'));
  }
  if (text.startsWith('{') || text.startsWith('"')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error(localize('hamsterbaseImport.invalidContent'), { cause: error });
    }
    return decodeContentPayload(unwrapEnvelope(parsed));
  }
  if (contentType === '' || contentType.startsWith('text/plain')) {
    const bytes = decodeBase64Bytes(text);
    if (bytes.byteLength === 0) {
      throw new Error(localize('hamsterbaseImport.invalidContent'));
    }
    return bytes;
  }

  throw new Error(localize('hamsterbaseImport.invalidContent'));
}

class ApiLevelError extends Error {}

async function requestHamsterbase(
  url: string,
  apiKey: string,
  options: HamsterbaseRequestOptions,
): Promise<Response> {
  const usingCustomFetch = Boolean(options.fetch);
  const fetchFn = options.fetch ?? globalThis.fetch;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    if (
      !usingCustomFetch &&
      typeof globalThis.location !== 'undefined' &&
      globalThis.location.protocol === 'https:' &&
      url.startsWith('http://')
    ) {
      throw new Error(localize('hamsterbaseImport.mixedContentError'), { cause: error });
    }
    throw new Error(localize('hamsterbaseImport.networkError'), { cause: error });
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error(localize('hamsterbaseImport.unauthorized'));
  }

  if (!response.ok) {
    const reason = await readErrorReason(response);
    throw new Error(
      localize('hamsterbaseImport.httpError', {
        status: response.status,
        reason: reason || response.statusText || 'Error',
      }),
    );
  }

  return response;
}

async function parseJsonResponse(response: Response): Promise<unknown> {
  let raw: unknown;
  try {
    raw = await response.json();
  } catch (error) {
    throw new Error(localize('hamsterbaseImport.invalidResponse'), { cause: error });
  }
  return unwrapEnvelope(raw);
}

function extractEnvelopeError(envelope: HamsterbaseApiEnvelope): string | undefined {
  for (const field of [
    envelope.errorMessage,
    envelope.message,
    envelope.errorCode,
    envelope.error,
  ]) {
    if (typeof field === 'string' && field.trim()) return field.trim();
  }
  return undefined;
}

function unwrapEnvelope(raw: unknown): unknown {
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'success' in raw) {
    const envelope = raw as HamsterbaseApiEnvelope;
    if (envelope.success === false) {
      throw new ApiLevelError(
        extractEnvelopeError(envelope) ?? localize('hamsterbaseImport.invalidResponse'),
      );
    }
    if (envelope.success === true && 'data' in envelope) {
      return envelope.data;
    }
  }
  return raw;
}

function parseWebpageRecord(entry: unknown): HamsterbaseWebpageItem | undefined {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return undefined;
  const record = entry as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id.trim()) return undefined;
  return {
    id: record.id.trim(),
    title: typeof record.title === 'string' ? record.title : undefined,
    excerpt: typeof record.excerpt === 'string' ? record.excerpt : undefined,
    liked: typeof record.liked === 'boolean' ? record.liked : undefined,
    link: typeof record.link === 'string' ? record.link : undefined,
    ext: typeof record.ext === 'string' ? record.ext : undefined,
    size: typeof record.size === 'number' ? record.size : undefined,
    read: typeof record.read === 'boolean' ? record.read : undefined,
    annotateCount: typeof record.annotateCount === 'number' ? record.annotateCount : undefined,
    labels: Array.isArray(record.labels)
      ? record.labels.filter((label): label is string => typeof label === 'string')
      : undefined,
    tags: Array.isArray(record.tags)
      ? record.tags.filter((tag): tag is string => typeof tag === 'string')
      : undefined,
    highlights: Array.isArray(record.highlights)
      ? (record.highlights as HamsterbaseHighlight[])
      : undefined,
    firstAddTime: typeof record.firstAddTime === 'number' ? record.firstAddTime : undefined,
    createTime: typeof record.createTime === 'number' ? record.createTime : undefined,
  };
}

function extractWebpageList(payload: unknown): readonly HamsterbaseWebpageItem[] {
  let candidate: unknown;
  if (Array.isArray(payload)) {
    candidate = payload;
  } else if (
    payload &&
    typeof payload === 'object' &&
    'webpages' in payload &&
    Array.isArray((payload as { webpages: unknown }).webpages)
  ) {
    candidate = (payload as { webpages: unknown[] }).webpages;
  } else {
    throw new Error(localize('hamsterbaseImport.invalidResponse'));
  }

  const items: HamsterbaseWebpageItem[] = [];
  for (const entry of candidate as unknown[]) {
    const parsed = parseWebpageRecord(entry);
    if (parsed) items.push(parsed);
  }
  return items;
}

function decodeContentPayload(payload: unknown): Uint8Array<ArrayBuffer> {
  let bytes: Uint8Array<ArrayBuffer>;
  if (typeof payload === 'string') {
    bytes = decodeBase64Bytes(payload);
  } else if (
    payload &&
    typeof payload === 'object' &&
    'content' in payload &&
    typeof (payload as { content: unknown }).content === 'string'
  ) {
    bytes = decodeBase64Bytes((payload as { content: string }).content);
  } else {
    throw new Error(localize('hamsterbaseImport.invalidContent'));
  }
  if (bytes.byteLength === 0) {
    throw new Error(localize('hamsterbaseImport.invalidContent'));
  }
  return bytes;
}

async function readErrorReason(response: Response): Promise<string | undefined> {
  try {
    const text = (await response.text()).trim();
    if (!text) return undefined;
    try {
      const parsed = JSON.parse(text) as HamsterbaseApiEnvelope;
      const reason = extractEnvelopeError(parsed);
      if (reason) return reason;
    } catch {
      // 非 JSON 响应，截取纯文本摘要
    }
    return text.slice(0, 120);
  } catch {
    return undefined;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
