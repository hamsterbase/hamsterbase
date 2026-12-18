import {
  createLibraryRuntime,
  openLibraryRuntime,
  verifyLibraryRuntime,
} from './internal/library-runtime.js';
import { deriveLibraryKeys, normalizeRecoveryPhrase } from './internal/crypto/keys.js';

import type { Namespace } from './namespace.js';
import type { LocalBackend } from './providers/local-backend/index.js';
import type { ObjectStorage } from './providers/object-storage/index.js';
import type { Logger, MediaType } from './shared.js';

export interface LibraryProviders {
  /**
   * Library 的本地 Heads 与 Catalog 同步基线。生命周期由调用方管理。
   */
  readonly local: LocalBackend;

  /** Library 的最终远端信息源。 */
  readonly remote: ObjectStorage;
}

export interface LibraryOptions {
  readonly providers: LibraryProviders;

  /** 命中列表的 Asset media type 在加密前使用 gzip 压缩。 */
  readonly gzipMediaTypes?: readonly MediaType[];
  readonly logger?: Logger;
}

export interface CreateLibraryOptions extends LibraryOptions {
  /** 省略时生成新的恢复短语；传入时使用该短语创建全新 Library。 */
  readonly recoveryPhrase?: string;
}

export interface OpenLibraryOptions extends LibraryOptions {
  /** 已有 Library 的恢复短语。 */
  readonly recoveryPhrase: string;
}

export interface VerifyLibraryOptions {
  /** 要检查 marker 的最终远端信息源。 */
  readonly remote: ObjectStorage;

  /** 用于派生远端 Library 路径的恢复短语。 */
  readonly recoveryPhrase: string;
}

export interface LibraryClient {
  /**
   * 创建一个无状态 namespace 句柄。同名重复调用返回互相独立的实例，不加载
   * 文档；Global、Catalog 与 Item 都在具体操作时从本地 Head 临时合并，远端发现
   * 由显式 sync 或缺失 Item 的 getItem() fallback 触发。
   */
  openNamespace(
    name: string,
    options?: {
      /** 已确认的正文在定向同步时从远端消失，重发前允许宿主核对同步目标。 */
      readonly onMissingItem?: () => Promise<void>;
      /** 复制附件时仅在确需写入新分块前检查存储目标。 */
      readonly beforeAssetWrite?: () => Promise<void>;
    },
  ): Promise<Namespace>;
}

export interface CreateLibraryResult {
  readonly library: LibraryClient;

  /** 新建 Library 的恢复短语；调用方必须安全备份。 */
  readonly recoveryPhrase: string;
}

/** 创建全新 Library；派生 scope 下已经存在 marker 时拒绝。 */
export function createLibrary(options: CreateLibraryOptions): Promise<CreateLibraryResult> {
  return createLibraryRuntime(options);
}

/** 以恢复短语打开 Library；不访问远端，远端发现由后续显式操作触发。 */
export function openLibrary(options: OpenLibraryOptions): Promise<LibraryClient> {
  return openLibraryRuntime(options);
}

/** 读取并校验恢复短语所定位的远端 Library marker。 */
export function verifyLibrary(options: VerifyLibraryOptions): Promise<void> {
  return verifyLibraryRuntime(options);
}

/** 规范化大小写、Unicode 与单词间空白。 */
export { normalizeRecoveryPhrase };

/** 返回恢复短语稳定派生的 256-bit 小写十六进制 Library scope。 */
export async function deriveLibraryScope(recoveryPhrase: string): Promise<string> {
  return (await deriveLibraryKeys(recoveryPhrase)).libraryScope;
}
