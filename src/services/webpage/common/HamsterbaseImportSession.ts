import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import {
  collectHamsterbaseTags,
  extractLegacyBookmarkUrl,
  fetchHamsterbaseWebpageContent,
  fetchHamsterbaseWebpageDetail,
  isSha256Hex,
  listHamsterbaseWebpagesPage,
  mapHamsterbaseHighlights,
  MAX_HAMSTERBASE_LIST_PAGES,
  normalizeHamsterbaseApiKey,
  normalizeHamsterbaseTimestamp,
  normalizeHamsterbaseUrl,
  parseHamsterbaseExt,
  type HamsterbaseWebpageItem,
} from '@/core/hamsterbaseApi';
import { mediaTypeForExtension } from '@/core/snapshotFileName';
import { parseHttpUrl } from '@/core/webpageUrl';
import type { AnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  webpageSaveCountBucket,
  type WebpageSaveFormat,
} from '@/platform/analytics/common/analyticsEvents';
import type { WebpageService } from '@/services/webpage/common/webpageService';
import { Emitter, type Event } from '@hamsterbase/foundation/event';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import { SnapshotDocument } from '@hamsterbase-vendor/snapshot-to-html';

export const MAX_VISIBLE_IMPORT_FAILURES = 50;

export type HamsterbaseImportPhase =
  | 'idle'
  | 'listing'
  | 'importing'
  | 'done'
  | 'partial'
  | 'stopped'
  | 'error';

export interface HamsterbaseImportFailure {
  readonly id: string;
  readonly title: string;
  readonly error: string;
}

/**
 * 桌面端旧版 HamsterBase 自动导入会话。
 * 打开弹窗即暂停同步并预加载当前资料库内容哈希 Set 用于去重（同 URL 不算重复），
 * 先拉完轻量元数据列表以固定总数，再逐篇导入；关闭弹窗即恢复同步并触发一次全量同步。
 */
export class HamsterbaseImportSession extends Disposable {
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange: Event<void> = this.changeEmitter.event;

  private urlValue = '';
  private apiKeyValue = '';
  private phaseValue: HamsterbaseImportPhase = 'idle';
  private totalValue = 0;
  private processedValue = 0;
  private importedValue = 0;
  private skippedValue = 0;
  private failedCountValue = 0;
  private readonly failedItemsValue: HamsterbaseImportFailure[] = [];
  private currentTitleValue: string | undefined;
  private errorValue: string | undefined;
  private abortController: AbortController | undefined;
  private existingAssetIdsPromise: Promise<Set<string>> | undefined;
  private disposedValue = false;

  constructor(
    private readonly webpageService: WebpageService,
    private readonly analytics?: AnalyticsService,
  ) {
    super();
    this._register(this.webpageService.suspendSync({ syncOnResume: true }));
    // 打开弹窗时直接初始化当前资料库的内容哈希集合，供本次导入 O(1) 去重。
    this.existingAssetIdsPromise = this.loadExistingAssetIds();
    void this.existingAssetIdsPromise.catch((cause: unknown) => {
      if (this.disposedValue || this.running) return;
      this.errorValue = errorMessage(cause);
      this.emit();
    });
  }

  get url(): string {
    return this.urlValue;
  }

  get apiKey(): string {
    return this.apiKeyValue;
  }

  get phase(): HamsterbaseImportPhase {
    return this.phaseValue;
  }

  get running(): boolean {
    return this.phaseValue === 'listing' || this.phaseValue === 'importing';
  }

  get canStart(): boolean {
    return !this.running && this.urlValue.trim().length > 0 && this.apiKeyValue.trim().length > 0;
  }

  get total(): number {
    return this.totalValue;
  }

  get processed(): number {
    return this.processedValue;
  }

  get imported(): number {
    return this.importedValue;
  }

  get skipped(): number {
    return this.skippedValue;
  }

  get failedCount(): number {
    return this.failedCountValue;
  }

  get failedItems(): readonly HamsterbaseImportFailure[] {
    return this.failedItemsValue;
  }

  get currentTitle(): string | undefined {
    return this.currentTitleValue;
  }

  get error(): string | undefined {
    return this.errorValue;
  }

  setUrl(value: string): void {
    if (this.running) return;
    this.urlValue = value;
    this.errorValue = undefined;
    this.emit();
  }

  setApiKey(value: string): void {
    if (this.running) return;
    this.apiKeyValue = value;
    this.errorValue = undefined;
    this.emit();
  }

  stop(): void {
    this.abortController?.abort();
  }

  override dispose(): void {
    this.disposedValue = true;
    this.abortController?.abort();
    super.dispose();
  }

  async startImport(): Promise<void> {
    if (this.running) return;

    let baseUrl: string;
    let apiKey: string;
    try {
      baseUrl = normalizeHamsterbaseUrl(this.urlValue);
      apiKey = normalizeHamsterbaseApiKey(this.apiKeyValue);
    } catch (cause) {
      this.errorValue = errorMessage(cause);
      this.emit();
      return;
    }

    const controller = new AbortController();
    this.abortController = controller;
    this.phaseValue = 'listing';
    this.totalValue = 0;
    this.processedValue = 0;
    this.importedValue = 0;
    this.skippedValue = 0;
    this.failedCountValue = 0;
    this.failedItemsValue.length = 0;
    this.currentTitleValue = undefined;
    this.errorValue = undefined;
    this.emit();

    let importedInRun = 0;
    let firstImportedFormat: WebpageSaveFormat | undefined;
    let listTruncatedError: string | undefined;
    const seenIds = new Set<string>();
    const allItems: HamsterbaseWebpageItem[] = [];
    const requestOptions = { signal: controller.signal };

    try {
      await this.webpageService.whenSyncPaused();
      if (this.isCancelled(controller)) {
        this.phaseValue = 'stopped';
        return;
      }

      const existingAssetIds = await (this.existingAssetIdsPromise ??= this.loadExistingAssetIds());
      if (this.isCancelled(controller)) {
        this.phaseValue = 'stopped';
        return;
      }

      // 先拉完轻量元数据列表再开始导入，保证进度条总数固定、百分比单调递增。
      let reachedListEnd = false;
      for (let page = 1; page <= MAX_HAMSTERBASE_LIST_PAGES; page += 1) {
        if (this.isCancelled(controller)) break;
        const pageItems = await listHamsterbaseWebpagesPage(
          { baseUrl, apiKey },
          page,
          requestOptions,
        );
        if (this.isCancelled(controller)) break;
        if (pageItems.length === 0) {
          reachedListEnd = true;
          break;
        }

        let addedInPage = 0;
        for (const item of pageItems) {
          if (seenIds.has(item.id)) continue;
          seenIds.add(item.id);
          allItems.push(item);
          addedInPage += 1;
        }
        if (addedInPage === 0) {
          // 服务端未分页而重复返回全部数据时按已拉取完毕处理，避免误报失败。
          reachedListEnd = true;
          break;
        }

        this.totalValue = allItems.length;
        this.emit();
      }

      if (this.isCancelled(controller)) {
        this.phaseValue = 'stopped';
        return;
      }

      if (!reachedListEnd) {
        listTruncatedError = localize('hamsterbaseImport.pageLimitReached', {
          count: allItems.length,
        });
      }

      this.totalValue = allItems.length;
      this.phaseValue = 'importing';
      this.emit();

      for (const item of allItems) {
        if (this.isCancelled(controller)) break;
        const displayTitle = item.title?.trim() || item.link?.trim() || item.id;
        this.currentTitleValue = displayTitle;
        this.emit();

        try {
          const normalizedHashId = isSha256Hex(item.id) ? item.id.toLowerCase() : undefined;
          if (normalizedHashId && existingAssetIds.has(normalizedHashId)) {
            this.skippedValue += 1;
            this.processedValue += 1;
            this.emit();
            continue;
          }

          const imported = await this.importSingleItem(
            { baseUrl, apiKey },
            item,
            displayTitle,
            normalizedHashId,
            existingAssetIds,
            controller,
          );
          if (imported.status === 'aborted') break;
          if (imported.status === 'imported') {
            this.importedValue += 1;
            importedInRun += 1;
            firstImportedFormat ??= imported.format;
          } else {
            this.skippedValue += 1;
          }
        } catch (cause) {
          if (this.isCancelled(controller)) break;
          this.recordFailure(item.id, displayTitle, errorMessage(cause));
        }

        this.processedValue += 1;
        this.emit();
      }

      if (this.isCancelled(controller)) {
        this.phaseValue = 'stopped';
      } else if (listTruncatedError) {
        this.phaseValue = 'error';
        this.errorValue = listTruncatedError;
      } else if (this.failedCountValue > 0) {
        if (this.importedValue === 0 && this.skippedValue === 0) {
          this.phaseValue = 'error';
          this.errorValue = localize('hamsterbaseImport.allFailed', {
            count: this.failedCountValue,
          });
        } else {
          this.phaseValue = 'partial';
        }
      } else {
        this.phaseValue = 'done';
      }
    } catch (cause) {
      if (this.isCancelled(controller)) {
        this.phaseValue = 'stopped';
      } else {
        this.phaseValue = 'error';
        this.errorValue = errorMessage(cause);
      }
    } finally {
      this.currentTitleValue = undefined;
      if (this.abortController === controller) {
        this.abortController = undefined;
      }
      if (importedInRun > 0) {
        if (firstImportedFormat) {
          this.analytics?.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
            source: 'hamsterbase_import',
            format: firstImportedFormat,
            count_bucket: webpageSaveCountBucket(importedInRun),
          });
        }
        try {
          await this.webpageService.refreshCatalog();
        } catch (cause) {
          this.errorValue =
            this.errorValue ??
            localize('hamsterbaseImport.refreshFailed', { reason: errorMessage(cause) });
        }
      }
      if (!this.disposedValue) {
        this.emit();
      }
    }
  }

  private async importSingleItem(
    credentials: { readonly baseUrl: string; readonly apiKey: string },
    item: HamsterbaseWebpageItem,
    displayTitle: string,
    expectedContentId: string | undefined,
    existingAssetIds: Set<string>,
    controller: AbortController,
  ): Promise<
    | { readonly status: 'imported'; readonly format: WebpageSaveFormat }
    | { readonly status: 'skipped' }
    | { readonly status: 'aborted' }
  > {
    const requestOptions = { signal: controller.signal };
    const format = parseHamsterbaseExt(item.ext);
    if (!format) {
      throw new Error(localize('hamsterbaseImport.unsupportedFormat', { ext: item.ext || '?' }));
    }

    // 列表接口仅返回 annotateCount 和 labels；存在批注或缺少批注计数时拉取单篇详情，避免静默丢失批注。
    const needsDetail =
      !item.highlights && (item.annotateCount === undefined || item.annotateCount > 0);
    const detail = needsDetail
      ? await fetchHamsterbaseWebpageDetail(credentials, item.id, requestOptions)
      : undefined;
    if (this.isCancelled(controller)) return { status: 'aborted' };

    const bytes = await fetchHamsterbaseWebpageContent(credentials, item.id, requestOptions);
    if (this.isCancelled(controller)) return { status: 'aborted' };

    if (
      !expectedContentId &&
      typeof item.size === 'number' &&
      item.size > 0 &&
      bytes.byteLength !== item.size
    ) {
      throw new Error(localize('hamsterbaseImport.contentMismatch'));
    }

    const fileName = `${item.id}.${format}`;
    const mediaType = mediaTypeForExtension(format);
    const bookmarkCandidateUrl = format === 'html' ? extractLegacyBookmarkUrl(bytes) : undefined;
    const rawTitle = detail?.title?.trim() || item.title?.trim() || '';
    const rawLink = detail?.link?.trim() || item.link?.trim() || '';
    const rawCreateTime =
      normalizeHamsterbaseTimestamp(detail?.createTime) ??
      normalizeHamsterbaseTimestamp(item.createTime);
    const rawFirstAddTime =
      normalizeHamsterbaseTimestamp(detail?.firstAddTime) ??
      normalizeHamsterbaseTimestamp(item.firstAddTime);

    const needsMetadataFallback =
      Boolean(bookmarkCandidateUrl) ||
      !rawTitle ||
      !rawLink ||
      (!rawCreateTime && !rawFirstAddTime);
    const parsedMetadata = needsMetadataFallback
      ? await SnapshotDocument.parseMetadata(
          new File([bytes], fileName, { type: mediaType }),
        ).catch(() => undefined)
      : undefined;
    if (this.isCancelled(controller)) return { status: 'aborted' };

    const createdAt =
      rawCreateTime ??
      rawFirstAddTime ??
      normalizeHamsterbaseTimestamp(parsedMetadata?.createTime) ??
      Date.now();
    const title = rawTitle || parsedMetadata?.title?.trim() || displayTitle;
    const url = rawLink || parsedMetadata?.link?.trim() || bookmarkCandidateUrl || '';
    const legacyBookmarkUrl = parsedMetadata?.bookmark
      ? parseHttpUrl(url || bookmarkCandidateUrl || '')
      : undefined;
    const tags = collectHamsterbaseTags(item.labels, item.tags, detail?.labels, detail?.tags);
    const annotations = mapHamsterbaseHighlights(detail?.highlights ?? item.highlights, createdAt);

    const result = await this.webpageService.importSnapshotBytes(
      {
        bytes,
        format,
        fileName,
        mediaType,
        title,
        url,
        createdAt,
        isFavorite: Boolean(detail?.liked ?? item.liked),
        isRead: Boolean(detail?.read ?? item.read),
        tags,
        annotations,
        expectedContentId,
        legacyBookmarkUrl,
        deferRefresh: true,
        signal: controller.signal,
      },
      existingAssetIds,
    );

    return result.status === 'done'
      ? { status: 'imported', format: legacyBookmarkUrl ? 'bookmark' : format }
      : { status: 'skipped' };
  }

  private loadExistingAssetIds(): Promise<Set<string>> {
    return this.webpageService.getExistingSnapshotAssetIds().catch((cause: unknown) => {
      this.existingAssetIdsPromise = undefined;
      throw cause;
    });
  }

  private recordFailure(id: string, title: string, error: string): void {
    this.failedCountValue += 1;
    if (this.failedItemsValue.length < MAX_VISIBLE_IMPORT_FAILURES) {
      this.failedItemsValue.push({ id, title, error });
    }
  }

  private isCancelled(controller: AbortController): boolean {
    return controller.signal.aborted || this.disposedValue;
  }

  private emit(): void {
    if (!this.disposedValue) this.changeEmitter.fire();
  }
}
