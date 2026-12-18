import type { WebpageAnnotation, WebpageId, WebpageSnapshotFormat } from '@hamsterbase/domain';

export interface WebpageSnapshotBytesInput {
  readonly bytes: Uint8Array;
  readonly format: WebpageSnapshotFormat;
  readonly fileName: string;
  readonly mediaType: string;
  readonly title: string;
  readonly url: string;
  readonly createdAt: number;
  readonly isFavorite?: boolean;
  readonly isRead?: boolean;
  readonly tags?: readonly string[];
  readonly annotations?: readonly WebpageAnnotation[];
  /** 旧版接口提供的期望 SHA-256 哈希；提供时会校验下载字节完整性。 */
  readonly expectedContentId?: string;
  /** 识别为旧版占位书签 HTML 时，以 URL 书签类型入库并用内容哈希标识来源去重。 */
  readonly legacyBookmarkUrl?: string;
  /** 批量导入时可延迟刷新目录，结束后统一调用 refreshCatalog。 */
  readonly deferRefresh?: boolean;
  /** 在进入持久化前检查取消信号，确保点击停止后不再写入新网页。 */
  readonly signal?: AbortSignal;
}

export type WebpageSnapshotBytesResult =
  | { readonly status: 'done'; readonly webpageId: WebpageId }
  | { readonly status: 'ignored'; readonly reason: 'duplicate-asset' };

export interface ImportTarget {
  suspendSync(options: { readonly syncOnResume: boolean }): { dispose(): void };
  whenSyncPaused(): Promise<void>;
  getExistingSnapshotAssetIds(): Promise<Set<string>>;
  importSnapshotBytes(
    input: WebpageSnapshotBytesInput,
    existingAssetIds: Set<string>,
  ): Promise<WebpageSnapshotBytesResult>;
  refreshCatalog(): Promise<void>;
}

export type ImportedFormat = WebpageSnapshotFormat | 'bookmark';
