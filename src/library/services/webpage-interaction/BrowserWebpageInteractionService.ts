import { IWebImportHost, type WebImportHost } from '@/platform/web-import/common/webImportHost';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import {
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import {
  IFileDownloadService,
  type FileDownloadService,
} from '@/platform/file-download/common/fileDownloadService';
import { configuredTranslationConnection } from '@/base/webpage-translation/translationConfig';
import {
  ITranslationService,
  type TranslationService,
} from '@/services/translation/common/translationService';
import { errorMessage } from '@/base/utils/error';
import type { WebpageId } from '@/core/domainTypes';
import { parseHttpUrl } from '@/core/webpageUrl';
import {
  OPEN_CONFIRM_DIALOG_COMMAND_ID,
  type ConfirmDialogOptions,
} from '@/library/services/dialogs/dialogCommands';
import {
  IWebpageBrowsingService,
  type WebpageBrowsingService,
} from '@/library/services/webpage-browsing/webpageBrowsingService';
import { localize } from '@/base/locales/nls';
import { Emitter } from '@hamsterbase/foundation/event';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import { ICommandService } from '@hamsterbase/foundation/commands';
import {
  IContextKeyService,
  type IContextKey,
  type IContextKeyService as ContextKeyService,
} from '@hamsterbase/foundation/contextkey';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import {
  SHOW_TOAST_COMMAND_ID,
  type ShowToastOptions,
} from '@/library/services/toast/showToastCommand';
import {
  DESKTOP_SETTINGS_TRANSLATION_PATH,
  DESKTOP_WEBPAGES_PATH,
  DESKTOP_WEBPAGES_LIBRARY_PATH,
  desktopWebpageListPath,
  desktopWebpagePath,
} from '@/library/services/desktop-routes/desktopRoutes';
import {
  INavigationService,
  type NavigationService,
} from '@/library/workbench/navigation/navigationService';
import { IViewsService, type ViewsService } from '@/library/workbench/views/viewsService';
import {
  AnnotationListViewId,
  ReaderModeAvailableContext,
  ReaderViewId,
  WebpageListViewId,
  type ReaderDocumentStatus,
  type ReaderMode,
  type ReaderModeState,
  type WebpageInteractionService,
} from './webpageInteractionService';

export class BrowserWebpageInteractionService
  extends Disposable
  implements WebpageInteractionService
{
  declare readonly _serviceBrand: undefined;
  readonly translation;
  private readonly translationEmitter = this._register(new Emitter<void>());
  readonly onDidChangeTranslation = this.translationEmitter.event;
  private activeId: string | undefined;
  private readonly activeEmitter = this._register(new Emitter<void>());
  readonly onDidChangeActiveAnnotation = this.activeEmitter.event;
  get activeAnnotationId(): string | undefined {
    return this.activeId;
  }
  private selectedId: string | undefined;
  private request = 0;
  private openRequest = 0;
  private pendingAnnotationTarget:
    | { readonly webpageId: WebpageId; readonly annotationId: string }
    | undefined;
  private readonly readerModeEmitter = this._register(new Emitter<void>());
  readonly onDidChangeReaderMode = this.readerModeEmitter.event;
  private readerModeState: ReaderModeState = {
    mode: 'snapshot',
    status: 'idle',
    lastDocumentUnavailable: false,
    displayMode: 'snapshot',
    canToggle: false,
  };
  get readerMode(): ReaderModeState {
    return this.readerModeState;
  }
  private readonly readerModeContext: IContextKey<boolean>;

  constructor(
    @IFileDownloadService private readonly downloads: FileDownloadService,
    @ITranslationService private readonly translations: TranslationService,
    @IWebImportHost private readonly importHost: WebImportHost,
    @IClipboardService private readonly clipboard: ClipboardService,
    @IWebpageService private readonly webpageService: WebpageService,
    @IViewsService private readonly viewsService: ViewsService,
    @IWebpageBrowsingService private readonly browsing: WebpageBrowsingService,
    @INavigationService private readonly navigationService: NavigationService,
    @ICommandService private readonly commandService: ICommandService,
    @IContextKeyService contextKeyService: ContextKeyService,
    @IAnalyticsService private readonly analytics: AnalyticsService,
  ) {
    super();
    this.translation = this._register(
      translations.createReader(() => this.translationEmitter.fire()),
    );
    this._register(translations.onDidChange(() => this.translation.configChanged()));
    this.readerModeContext = ReaderModeAvailableContext.bindTo(contextKeyService);
    this.selectedId = webpageService.selectedId;
    // 切换网页或离开网页库时清除激活的批注。
    this._register(
      webpageService.onDidChangeSelection(() => {
        if (webpageService.selectedId === this.selectedId) return;
        this.selectedId = webpageService.selectedId;
        this.translation.reset();
        this.clear();
      }),
    );
    this._register(
      webpageService.onDidChange(() => {
        this.flushPendingAnnotationTarget();
      }),
    );
    this._register(
      navigationService.onDidChangeLocation(() => {
        if (!navigationService.location.pathname.startsWith(DESKTOP_WEBPAGES_PATH)) {
          this.pendingAnnotationTarget = undefined;
          this.translation.reset();
          this.clear();
        }
      }),
    );
  }

  toggleTranslation() {
    if (this.translation.active) this.translation.off();
    else this.showTranslation();
  }

  openTranslationSettings() {
    const { pathname, search } = this.navigationService.location;
    void this.navigationService.navigate(DESKTOP_SETTINGS_TRANSLATION_PATH, {
      state: { returnTo: pathname + search },
    });
  }

  showTranslation(restart = false) {
    if (this.readerMode.status !== 'ready') return;
    if (!this.translations.ready && !this.translations.error) return;
    if (!configuredTranslationConnection(this.translations.config)) {
      if (!restart) {
        this.analytics.track(ANALYTICS_EVENTS.TRANSLATION_ENABLED, { configured: false });
      }
      this.showToast({ message: localize('translation.configureFirst') });
      this.openTranslationSettings();
      return;
    }
    if (!restart) {
      this.analytics.track(ANALYTICS_EVENTS.TRANSLATION_ENABLED, {
        configured: true,
        display_mode: this.translation.mode,
      });
    }
    if (this.readerMode.displayMode === 'snapshot') this.toggleReaderMode();
    this.translation.show(restart);
  }

  setPreferredReaderMode(mode: ReaderMode): void {
    this.updateReaderMode(mode);
  }

  toggleReaderMode(): void {
    if (!this.readerModeState.canToggle) return;
    this.updateReaderMode(this.readerModeState.displayMode === 'reader' ? 'snapshot' : 'reader');
  }

  setReaderMode(mode: ReaderMode): void {
    if (mode === this.readerModeState.mode) return;
    this.updateReaderMode(mode);
  }

  setReaderDocumentStatus(status: ReaderDocumentStatus): void {
    if (status === this.readerModeState.status) return;
    this.updateReaderMode(this.readerModeState.mode, status);
  }

  /** 阅读模式仍在生成时保持阅读模式（正文暂为空），避免先显示快照再跳变。 */
  private updateReaderMode(mode: ReaderMode, status = this.readerModeState.status): void {
    const displayMode = mode === 'reader' && status !== 'unavailable' ? 'reader' : 'snapshot';
    const lastDocumentUnavailable =
      status === 'unavailable' ||
      (status !== 'ready' && this.readerModeState.lastDocumentUnavailable);
    const canToggle =
      status === 'ready' ||
      (displayMode === 'reader' && status === 'parsing' && !lastDocumentUnavailable);
    this.readerModeState = { mode, status, displayMode, canToggle, lastDocumentUnavailable };
    this.readerModeContext.set(canToggle);
    this.readerModeEmitter.fire();
    // 阅读器先采集当前译文位置，再结束翻译会话。
    if (this.readerModeState.displayMode === 'snapshot' && this.translation.active)
      this.translation.off();
  }

  activateFromReader(annotationId: string): void {
    const request = this.activate(annotationId);
    void this.viewsService.openView(AnnotationListViewId).then((list) => {
      if (this.isCurrent(request)) list?.revealAnnotation(annotationId);
    });
  }

  activateFromList(annotationId: string): void {
    const request = this.activate(annotationId);
    void this.viewsService.openView(AnnotationListViewId).then((list) => {
      if (this.isCurrent(request)) list?.revealAnnotation(annotationId);
    });
    void this.viewsService.openView(ReaderViewId).then((reader) => {
      if (this.isCurrent(request)) reader?.revealAnnotation(annotationId);
    });
  }

  async openWebpage(id: WebpageId): Promise<void> {
    this.pendingAnnotationTarget = undefined;
    const { pathname } = this.navigationService.location;
    const onLibrary =
      pathname === DESKTOP_WEBPAGES_LIBRARY_PATH ||
      pathname.startsWith(`${DESKTOP_WEBPAGES_LIBRARY_PATH}/`);
    const { scope, webpages } = this.browsing.state;
    const keepScope = onLibrary && webpages.some((webpage) => webpage.id === id);
    const target = desktopWebpagePath(id, keepScope ? scope : 'all');
    const request = (this.openRequest += 1);
    await this.navigationService.navigate(target);
    // 等待期间又打开了其他网页或离开了该路由时放弃，不抢走用户新的焦点位置。
    const isLatest = () => {
      const location = this.navigationService.location;
      return request === this.openRequest && location.pathname + location.search === target;
    };
    if (!isLatest()) return;
    const list = await this.viewsService.openView(WebpageListViewId);
    if (isLatest()) list?.focusWebpage(id);
  }

  async openWebpageAnnotation(id: WebpageId, annotationId: string): Promise<void> {
    const target = desktopWebpagePath(id, 'all');
    const request = (this.openRequest += 1);
    this.pendingAnnotationTarget = { webpageId: id, annotationId };
    await this.navigationService.navigate(target);
    const isLatest = () => {
      const location = this.navigationService.location;
      return request === this.openRequest && location.pathname + location.search === target;
    };
    if (!isLatest()) {
      if (
        this.pendingAnnotationTarget?.webpageId === id &&
        this.pendingAnnotationTarget.annotationId === annotationId
      ) {
        this.pendingAnnotationTarget = undefined;
      }
      return;
    }
    this.flushPendingAnnotationTarget();
  }

  private flushPendingAnnotationTarget(): void {
    const target = this.pendingAnnotationTarget;
    if (!target) return;
    const state = this.webpageService.getState();
    if (state.selectedId !== target.webpageId) return;
    if (state.info.phase === 'error') {
      this.pendingAnnotationTarget = undefined;
      return;
    }
    if (state.info.phase !== 'ready' || state.info.value?.metadata.id !== target.webpageId) return;
    this.pendingAnnotationTarget = undefined;
    if (!state.info.value.annotations.some((item) => item.id === target.annotationId)) return;
    this.activateFromList(target.annotationId);
  }

  private readonly exports = new Set<WebpageId>();
  private readonly exportEmitter = this._register(new Emitter<void>());
  readonly onDidChangeExport = this.exportEmitter.event;
  isExporting(id: WebpageId) {
    return this.exports.has(id);
  }
  private readonly restores = new Set<WebpageId>();
  private readonly restoreEmitter = this._register(new Emitter<void>());
  readonly onDidChangeRestore = this.restoreEmitter.event;
  isRestoring(id: WebpageId) {
    return this.restores.has(id);
  }
  async restoreWebpage(id: WebpageId): Promise<void> {
    if (this.isRestoring(id)) return;
    this.restores.add(id);
    this.restoreEmitter.fire();
    try {
      await this.webpageService.restoreWebpage(id);
      this.showToast({ message: localize('webpage.restored'), variant: 'success' });
    } catch (error) {
      this.showToast({
        message: localize('webpage.restoreFailed'),
        variant: 'error',
        description: errorMessage(error),
      });
    } finally {
      this.restores.delete(id);
      this.restoreEmitter.fire();
    }
  }
  openOriginal(url: string): void {
    const target = parseHttpUrl(url);
    if (!target) return;
    if (this.importHost.native)
      void this.importHost.native
        .openExternal(target)
        .catch((error) => this.showToast({ message: errorMessage(error), variant: 'error' }));
    else window.open(target, '_blank', 'noopener,noreferrer');
  }

  async copyOriginalLink(url: string): Promise<void> {
    const target = parseHttpUrl(url);
    if (!target) return;
    try {
      await this.clipboard.writeText(target);
      this.showToast({ message: localize('webpage.urlCopied'), variant: 'success' });
    } catch (error) {
      this.showToast({
        message: localize('webpage.copyUrlFailed'),
        description: errorMessage(error),
        variant: 'error',
      });
    }
  }

  async exportSnapshot(id: WebpageId): Promise<void> {
    if (this.isExporting(id)) return;
    this.exports.add(id);
    this.exportEmitter.fire();
    try {
      const file = await this.webpageService.exportSnapshot(id);
      if ((await this.downloads.save(file.bytes, file.fileName, file.mediaType)) === false) return;
      this.showToast({ message: localize('snapshot.exported'), variant: 'success' });
    } catch (error) {
      this.showToast({
        message: localize('snapshot.exportFailed'),
        variant: 'error',
        description: errorMessage(error),
      });
    } finally {
      this.exports.delete(id);
      this.exportEmitter.fire();
    }
  }
  async requestDeleteWebpage(id: WebpageId): Promise<void> {
    const item = this.webpageService.getState().items.find((entry) => entry.id === id);
    if (!item) return;
    await this.commandService.executeCommand(OPEN_CONFIRM_DIALOG_COMMAND_ID, {
      title: localize('webpage.deleteTitle'),
      description: localize('webpage.deleteDescription', { title: item.title }),
      confirmLabel: localize('annotation.deleteAction'),
      danger: true,
      onConfirm: () => this.deleteWebpage(id),
    } satisfies ConfirmDialogOptions);
  }
  private async deleteWebpage(id: WebpageId) {
    const { webpages, scope, selected } = this.browsing.state;
    const location = this.navigationService.location;
    const wasSelected = selected?.id === id || this.webpageService.selectedId === id;
    const index = webpages.findIndex((entry) => entry.id === id);
    const neighbor = webpages[index + 1] ?? webpages[index - 1];
    const restore = await this.webpageService.deleteWebpage(id);
    if (wasSelected && this.navigationService.location === location && index >= 0) {
      this.clear();
      this.navigationService.navigate(
        neighbor ? desktopWebpagePath(neighbor.id, scope) : desktopWebpageListPath(scope),
        { replace: true, state: 'auto' },
      );
    }
    this.showUndo(localize('webpage.deleted'), async () => {
      await restore();
      const { pathname } = this.navigationService.location;
      const current = this.browsing.state;
      if (
        (pathname === DESKTOP_WEBPAGES_LIBRARY_PATH ||
          pathname.startsWith(DESKTOP_WEBPAGES_LIBRARY_PATH + '/')) &&
        current.webpages.some((entry) => entry.id === id)
      )
        this.navigationService.navigate(desktopWebpagePath(id, current.scope), {
          replace: true,
          state: 'auto',
        });
    });
  }
  async deleteAnnotation(annotationId: string): Promise<void> {
    const state = this.webpageService.getState();
    if (!state.info.value?.annotations.some((item) => item.id === annotationId)) return;
    const undo = await this.webpageService.deleteAnnotation(annotationId);
    if (this.activeId === annotationId) this.clear();
    this.showUndo(localize('annotation.deleted'), undo);
  }
  private showUndo(message: string, undo: () => Promise<void>): void {
    const showDeleted = (error?: string) =>
      this.showToast({
        message,
        description: error,
        variant: error ? 'error' : 'success',
        duration: error ? 0 : 10000,
        action: {
          label: localize('common.undo'),
          onClick: async () => {
            try {
              await undo();
            } catch (value) {
              showDeleted(errorMessage(value));
            }
          },
        },
      });
    showDeleted();
  }

  private activate(annotationId: string): number {
    if (this.activeId !== annotationId) {
      this.activeId = annotationId;
      this.activeEmitter.fire();
    }
    this.request += 1;
    return this.request;
  }

  /** 异步打开视图后，只在网页未切换且仍是最新一次请求时继续定位。 */
  private isCurrent(request: number): boolean {
    return request === this.request && this.webpageService.selectedId === this.selectedId;
  }

  private clear(): void {
    this.request += 1;
    if (this.activeId === undefined) return;
    this.activeId = undefined;
    this.activeEmitter.fire();
  }

  private showToast(options: ShowToastOptions): void {
    void this.commandService.executeCommand(SHOW_TOAST_COMMAND_ID, options);
  }
}
