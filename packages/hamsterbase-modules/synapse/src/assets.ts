import type { AssetId, ChunkId, MediaType } from './shared.js';

export interface AssetMeta {
  readonly mediaType?: MediaType;
  readonly fileName?: string;
}

export interface AssetChunkRef {
  readonly id: ChunkId;
  /** 压缩和加密前的 chunk 字节数。 */
  readonly byteLength: number;
  readonly encoding: 'identity' | 'gzip';
}

export interface AssetRef {
  readonly id: AssetId;
  readonly byteLength: number;
  readonly mediaType?: MediaType;
  readonly fileName?: string;
  readonly chunks: readonly AssetChunkRef[];
}

export interface AssetProgress {
  readonly completedBytes: number;
  readonly totalBytes: number;
}

export interface UploadAssetOptions {
  readonly onProgress?: (progress: AssetProgress) => void;
  /** 允许用本次上传的原件修复相同内容地址的坏块。默认拒绝覆盖，未知格式始终拒绝覆盖。 */
  readonly repairCorruptChunks?: boolean;
}
