import { sha256 } from '@noble/hashes/sha2.js';
import { LoroDoc, VersionVector } from 'loro-crdt';

import type { Bytes } from './bytes.js';
import { asBytes, toHex, utf8 } from './bytes.js';
import { contentHash } from './crypto/hash.js';

/** 文档在 Head store 中的寻址目标；不写入 Loro 文档。 */
export type DocTarget =
  | { readonly kind: 'global'; readonly namespace: string }
  | { readonly kind: 'catalog'; readonly namespace: string; readonly prefix: string }
  | { readonly kind: 'item'; readonly namespace: string; readonly itemId: string };

/** 创建尚未包含任何操作的文档，用于首次导入已有远端 Head。 */
export function createEmptyDoc(): LoroDoc {
  return new LoroDoc();
}

/** 在 API 入口取得已提交文档的内部独占副本。 */
export function forkCommittedDocument(document: LoroDoc): LoroDoc {
  if (document.getUncommittedOpsAsJson() !== undefined) {
    throw new Error('document must be committed before save');
  }
  return document.fork();
}

/** 确认候选内容是可解析的 Loro snapshot，并返回导入后的文档。 */
export function validateSnapshot(snapshot: Uint8Array): LoroDoc {
  try {
    return LoroDoc.fromSnapshot(asBytes(snapshot));
  } catch (error) {
    throw new Error(`invalid loro snapshot: ${String(error)}`);
  }
}

export function exportSnapshot(doc: LoroDoc): Bytes {
  return new Uint8Array(doc.export({ mode: 'snapshot' })) as Bytes;
}

export function encodedVersion(doc: LoroDoc): Bytes {
  return new Uint8Array(doc.version().encode()) as Bytes;
}

export interface DocumentVersion {
  readonly versionEnc: Bytes;
  readonly snapshot: Bytes;
}

/** 从内部独占且已提交的文档导出可保存版本。 */
export function documentVersion(owned: LoroDoc): DocumentVersion {
  const versionEnc = encodedVersion(owned);
  const snapshot = exportSnapshot(owned);
  return { versionEnc, snapshot };
}

/** 将 version vector 规范化为按数值 peer ID 排序的 JSON 字节。 */
export function canonicalVersion(encoded: Uint8Array): Bytes {
  const entries = [...VersionVector.decode(asBytes(encoded)).toJSON().entries()].sort(
    ([left], [right]) => {
      const a = BigInt(left);
      const b = BigInt(right);
      return a < b ? -1 : a > b ? 1 : 0;
    },
  );
  return utf8(JSON.stringify(entries));
}

/** 规范化 version vector 编码的 SHA-256。 */
export function versionHashOf(encoded: Uint8Array): Promise<string> {
  const bytes = canonicalVersion(encoded);
  // 常见版本向量只有几十字节，直接计算可省去一次异步调度。大向量仍交给 WebCrypto。
  return bytes.length <= 1024 ? Promise.resolve(toHex(sha256(bytes))) : contentHash(bytes);
}

const EMPTY_VERSION = new LoroDoc().version();

/** 判断版本向量是否为空（文档不含任何操作）。 */
export function isEmptyVersion(encoded: Uint8Array): boolean {
  return VersionVector.decode(asBytes(encoded)).compare(EMPTY_VERSION) === 0;
}

/** 语义化版本相等：解码后比较，字节编码差异不影响结果。 */
export function sameVersion(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  if (a === undefined || b === undefined) {
    return a === undefined && b === undefined;
  }
  const left = VersionVector.decode(asBytes(a));
  const right = VersionVector.decode(asBytes(b));
  return left.compare(right) === 0;
}
