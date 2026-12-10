import { parseSnapshot } from '@hamsterbase-vendor/snapshot-to-html/parse';
import type {
  ParsedSnapshot,
  SnapshotFormat,
  SnapshotResource,
} from '@hamsterbase-vendor/snapshot-to-html';

const INLINE_THRESHOLD = 4096;
const TEXT_SCAN_THRESHOLD = 64 * 1024;
// Readability 会把短于 133 字符的 base64 图片当作 1px 占位图移除，因此占位符保持足够长度。
const TOKEN_PADDING = 'A'.repeat(110);
// 仅匹配单行连续合法 Base64 负载，避免吞掉无引号 HTML 属性后的换行与后续属性。
const INLINE_BASE64_PATTERN =
  /(data:[a-zA-Z0-9.+_-]+\/[a-zA-Z0-9.+_-]+(?:;[a-zA-Z0-9.+_-]+=[^;,"'\s)]+)*;base64,)([A-Za-z0-9+/]{4094,}={0,2})(?![A-Za-z0-9+/=])/gi;
const STRICT_BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const HAS_BASE64_PREFIX = /;base64,/i;

const encoder = new TextEncoder();

interface WorkerRequest {
  readonly id: number;
  readonly bytes: ArrayBuffer;
  readonly format: SnapshotFormat;
}

function createPrefix(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return `__HBRES_${hex}_`;
}

function isStrictBase64(value: string): boolean {
  return (
    value.length >= INLINE_THRESHOLD && value.length % 4 === 0 && STRICT_BASE64_PATTERN.test(value)
  );
}

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    const parsed = parseSnapshot(data.bytes, data.format);
    const prefix = createPrefix();
    const entries: [string, Uint8Array<ArrayBuffer>][] = [];
    const transfers: ArrayBuffer[] = [];

    const registerPayload = (text: string): string => {
      const token = `${prefix}${entries.length}_${TOKEN_PADDING}__`;
      const encoded = encoder.encode(text);
      entries.push([token, encoded]);
      transfers.push(encoded.buffer);
      return token;
    };

    const stripLargeDataUris = (text: string): string => {
      if (text.length < TEXT_SCAN_THRESHOLD || !HAS_BASE64_PREFIX.test(text)) return text;
      return text.replace(INLINE_BASE64_PATTERN, (fullMatch, header: string, payload: string) =>
        isStrictBase64(payload) ? `${header}${registerPayload(payload)}` : fullMatch,
      );
    };

    const main: ParsedSnapshot['main'] = {
      ...parsed.main,
      data: { type: 'text', value: stripLargeDataUris(parsed.main.data.value) },
    };

    const resources: SnapshotResource[] = parsed.resources.map((resource) => {
      if (resource.data.type === 'base64' && resource.data.value.length > INLINE_THRESHOLD) {
        const clean = resource.data.value.replace(/\s+/g, '');
        // 仅对严格合法的 Base64 拆出占位符；异常内容留给 DOMParser/setAttribute 按普通文本转义。
        if (isStrictBase64(clean)) {
          return {
            ...resource,
            data: { type: 'base64', value: registerPayload(clean) },
          };
        }
      }
      if (resource.data.type === 'text' && resource.data.value.length >= TEXT_SCAN_THRESHOLD) {
        return {
          ...resource,
          data: { type: 'text', value: stripLargeDataUris(resource.data.value) },
        };
      }
      return resource;
    });

    const snapshot: ParsedSnapshot = {
      ...parsed,
      main,
      resources,
    };

    self.postMessage({ id: data.id, snapshot, prefix, entries }, { transfer: transfers });
  } catch (error) {
    self.postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
