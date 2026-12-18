export type ItemId = string;
export type AssetId = string;
export type ChunkId = string;
export type MediaType = string;

export class MissingAssetChunkError extends Error {
  constructor(readonly key: string) {
    super(`remote chunk missing: ${key}`);
    this.name = 'MissingAssetChunkError';
  }
}

/** 已读到分块，但无法通过解密、解压或完整性校验。 */
export class CorruptAssetChunkError extends Error {
  constructor(
    readonly key: string,
    cause: unknown,
  ) {
    super(`corrupt asset chunk ${key}: ${cause instanceof Error ? cause.message : String(cause)}`, {
      cause,
    });
    this.name = 'CorruptAssetChunkError';
  }
}

export interface Logger {
  debug(message: string, fields?: Readonly<Record<string, unknown>>): void;
  info(message: string, fields?: Readonly<Record<string, unknown>>): void;
  warn(message: string, fields?: Readonly<Record<string, unknown>>): void;
  error(message: string, fields?: Readonly<Record<string, unknown>>): void;
}

/**
 * 远端对象由更新版本的协议写入，当前版本无法读取。
 *
 * 调用方应提示升级；SDK 不会删除、隔离或覆盖这类对象。
 */
export class UnsupportedFormatError extends Error {
  constructor(readonly formatVersion: number) {
    super(`unsupported envelope version: ${formatVersion}`);
    this.name = 'UnsupportedFormatError';
  }
}
