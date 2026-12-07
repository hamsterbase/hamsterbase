import { ICommandService } from '@hamsterbase/foundation/commands';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { normalizeClipUrl } from '@/core/clipUrl';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import { desktopWebpagePath } from '@/library/services/desktop-routes/desktopRoutes';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import {
  IWebpageInteractionService,
  type WebpageInteractionService,
} from '@/library/services/webpage-interaction/webpageInteractionService';
import type { StartupContribution } from '@/library/workbench/contributions/ContributionRegistry';
import { ILayoutService, type LayoutService } from '@/library/workbench/layout/layoutService';
import {
  INavigationService,
  type NavigationService,
} from '@/library/workbench/navigation/navigationService';
import {
  IExtensionHostService,
  type ExtensionHostService,
} from '@/platform/chrome-extension/common/extensionHost';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import type { PendingClipRecord } from '@/platform/chrome-extension/common/clipStore';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';

const CLIP_WAIT_TIMEOUT_MS = 3_000;

function clipFileName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${cleaned || 'webpage'}.mhtml`;
}

function toMhtmlFile(record: PendingClipRecord): File {
  return new File([record.mhtml], clipFileName(record.title), {
    type: 'multipart/related',
    lastModified: record.capturedAt,
  });
}

/**
 * Chrome 扩展剪藏协调：
 * - 启动时根据查询参数切入专注阅读模式、加载待剪藏的 MHTML 草稿或执行自动保存；
 * - 实时把已保存网页的规范化 URL 索引同步给扩展后台用于图标徽标识别；
 * - 承接后台静默保存快捷键触发的导入请求。
 */
export class ExtensionClipContribution extends Disposable implements StartupContribution {
  readonly ready: Promise<void>;
  private lastPublishedSignature = '';

  constructor(
    @IExtensionHostService private readonly extensionHost: ExtensionHostService,
    @IWebpageService private readonly webpageService: WebpageService,
    @ILibraryService private readonly libraryService: LibraryService,
    @ILayoutService private readonly layoutService: LayoutService,
    @IWebpageInteractionService private readonly interactionService: WebpageInteractionService,
    @INavigationService private readonly navigationService: NavigationService,
    @ICommandService private readonly commandService: ICommandService,
    @IAnalyticsService private readonly analytics: AnalyticsService,
  ) {
    super();
    if (!extensionHost.isExtension) {
      this.ready = Promise.resolve();
      return;
    }

    const params = new URLSearchParams(navigationService.location.search);
    const mode = params.get('mode');
    const clipId = params.get('clip');
    const autoSave = params.get('autoSave') === '1';
    const clipError = params.get('clipError');

    if (mode === 'reader') {
      this.layoutService.setVisible(desktopParts.primarySidebar, false);
      this.interactionService.setReaderMode('reader');
    }

    this._register(this.webpageService.onDidChange(() => void this.publishSavedUrls()));
    this._register(this.libraryService.onDidChange(() => void this.publishSavedUrls()));
    this._register(
      toDisposable(
        this.extensionHost.onBackgroundImportRequest((pendingId) =>
          this.importPendingClip(pendingId),
        ),
      ),
    );
    void this.publishSavedUrls();

    if (clipId) {
      this.ready = this.openPendingClip(clipId, autoSave);
    } else {
      if (clipError) {
        this.showToastAfterMount(localize('extension.clipUnavailable'), 'error');
      }
      this.ready = Promise.resolve();
    }
  }

  private async openPendingClip(clipId: string, autoSave: boolean): Promise<void> {
    const pending = await this.extensionHost.readPendingClip(clipId).catch(() => undefined);
    if (!pending) {
      this.showToastAfterMount(localize('extension.clipUnavailable'), 'error');
      return;
    }

    await this.waitForCatalogLoaded();
    const normalized = pending.normalizedUrl ?? normalizeClipUrl(pending.url);
    if (normalized) {
      const existing = this.webpageService
        .getState()
        .items.find((item) => normalizeClipUrl(item.url) === normalized);
      if (existing) {
        await this.extensionHost.deletePendingClip(clipId).catch(() => undefined);
        await this.navigationService.navigate(desktopWebpagePath(existing.id), {
          replace: true,
          state: autoSave ? 'auto' : undefined,
        });
        return;
      }
    }

    const file = toMhtmlFile(pending);
    await this.webpageService.openDraft({
      file,
      title: pending.title,
      url: pending.url,
    });
    await this.extensionHost.deletePendingClip(clipId).catch(() => undefined);

    if (autoSave) {
      void this.webpageService
        .saveDraft()
        .then(() => this.showToastAfterMount(localize('extension.savedToast'), 'success'))
        .catch(() => this.showToastAfterMount(localize('extension.saveFailed'), 'error'));
    }
  }

  private async importPendingClip(clipId: string): Promise<string | undefined> {
    const pending = await this.extensionHost.readPendingClip(clipId);
    if (!pending) return undefined;
    try {
      const [result] = await this.webpageService.importFiles([
        {
          file: toMhtmlFile(pending),
          title: pending.title,
          url: pending.url,
        },
      ]);
      if (result?.status === 'done') {
        this.analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
          source: 'extension',
          format: 'mhtml',
          count_bucket: '1',
        });
      }
      const webpageId =
        result?.status === 'done'
          ? result.webpageId
          : result?.status === 'ignored'
            ? result.duplicateWebpageId
            : undefined;
      if (webpageId) await this.publishSavedUrls();
      return webpageId;
    } finally {
      await this.extensionHost.deletePendingClip(clipId).catch(() => undefined);
    }
  }

  private waitForCatalogLoaded(): Promise<void> {
    if (this.webpageService.getState().phase !== 'loading') return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        disposable.dispose();
        resolve();
      }, CLIP_WAIT_TIMEOUT_MS);
      const disposable = this.webpageService.onDidChange(() => {
        if (this.webpageService.getState().phase === 'loading') return;
        clearTimeout(timer);
        disposable.dispose();
        resolve();
      });
    });
  }

  private async publishSavedUrls(): Promise<void> {
    const libraryId = this.libraryService.getState().libraryId;
    const webpageState = this.webpageService.getState();
    if (!libraryId || webpageState.phase === 'loading') return;

    const urls: Record<string, string> = {};
    // items 按 updatedAt 降序排列，同一规范化网址保留最新一篇。
    for (const item of webpageState.items) {
      const normalized = normalizeClipUrl(item.url);
      if (normalized && !(normalized in urls)) {
        urls[normalized] = item.id;
      }
    }
    const signature = `${libraryId}:${Object.entries(urls)
      .map(([key, id]) => `${key}=${id}`)
      .join('\n')}`;
    if (signature === this.lastPublishedSignature) return;
    this.lastPublishedSignature = signature;
    await this.extensionHost.publishSavedUrls(libraryId, urls).catch(() => undefined);
  }

  private showToastAfterMount(message: string, variant: 'success' | 'error'): void {
    window.setTimeout(() => {
      void this.commandService
        .executeCommand(SHOW_TOAST_COMMAND_ID, { message, variant })
        .catch(() => undefined);
    }, 0);
  }
}
