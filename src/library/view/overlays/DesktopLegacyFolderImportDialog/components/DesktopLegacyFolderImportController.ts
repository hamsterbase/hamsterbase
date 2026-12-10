import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import {
  initialLegacyFolderImportState,
  type LegacyFolderImportState,
} from '@/core/legacyFolderImport';
import { DesktopOverlayController } from '@/library/workbench/overlay/DesktopOverlayController';
import {
  IDesktopOverlayService,
  type DesktopOverlayInitOptions,
  type DesktopOverlayService,
} from '@/library/workbench/overlay/desktopOverlayService';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  webpageSaveCountBucket,
} from '@/platform/analytics/common/analyticsEvents';
import {
  ILegacyFolderImportService,
  type LegacyFolderImportService,
} from '@/platform/legacy-folder-import/common/legacyFolderImportService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import { Emitter, Event } from '@hamsterbase/foundation/event';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';

export const DESKTOP_LEGACY_FOLDER_IMPORT_DIALOG_ID = 'desktop-legacy-folder-import-dialog';

export class DesktopLegacyFolderImportController extends DesktopOverlayController {
  static create(instantiationService: IInstantiationService, folder: string): void {
    const desktopOverlayService = instantiationService.invokeFunction((accessor) =>
      accessor.get(IDesktopOverlayService),
    );
    desktopOverlayService.createOverlay(
      'dialog',
      DESKTOP_LEGACY_FOLDER_IMPORT_DIALOG_ID,
      (options) =>
        instantiationService.createInstance(DesktopLegacyFolderImportController, options, folder),
    );
  }

  private readonly viewEmitter = this._register(new Emitter<void>());
  readonly onDidChange: Event<void>;

  private stateValue: LegacyFolderImportState = initialLegacyFolderImportState();
  private showFailuresValue = false;
  private stoppingValue = false;
  private closedValue = false;
  private runGeneration = 0;

  constructor(
    options: DesktopOverlayInitOptions,
    initialFolder: string,
    @IDesktopOverlayService desktopOverlayService: DesktopOverlayService,
    @IWebpageService private readonly webpageService: WebpageService,
    @ILegacyFolderImportService
    private readonly legacyFolderImportService: LegacyFolderImportService,
    @IAnalyticsService private readonly analytics: AnalyticsService,
  ) {
    super(options, desktopOverlayService);
    // 主进程 flush() 已完成本地 disk.sync() 并排入云同步队列，关闭弹窗时恢复同步即可自动派发云端同步，无需再扫一遍本地磁盘。
    this._register(this.webpageService.suspendSync({ syncOnResume: false }));
    this._register(
      this.legacyFolderImportService.onProgress((next) => {
        if (this.closedValue || !this.running) return;
        if (next.phase !== 'scanning' && next.phase !== 'importing' && next.phase !== 'saving') {
          return;
        }
        this.stateValue = next;
        this.viewEmitter.fire();
      }),
    );
    this.onDidChange = Event.any(this.onStatusChange, this.viewEmitter.event);
    void this.startFolder(initialFolder);
  }

  get state(): LegacyFolderImportState {
    return this.stateValue;
  }

  get running(): boolean {
    return (
      this.stateValue.phase === 'scanning' ||
      this.stateValue.phase === 'importing' ||
      this.stateValue.phase === 'saving'
    );
  }

  get stopping(): boolean {
    return this.stoppingValue;
  }

  get showFailures(): boolean {
    return this.showFailuresValue;
  }

  toggleFailures(): void {
    this.showFailuresValue = !this.showFailuresValue;
    this.viewEmitter.fire();
  }

  stop(): void {
    if (!this.running || this.stoppingValue || this.stateValue.phase === 'saving') return;
    this.stoppingValue = true;
    this.viewEmitter.fire();
    void this.legacyFolderImportService.stop().catch(() => undefined);
  }

  async chooseAndRestart(): Promise<void> {
    if (this.running || this.closedValue) return;
    const folder = await this.legacyFolderImportService.chooseFolder().catch(() => undefined);
    if (!folder || this.closedValue) return;
    void this.startFolder(folder);
  }

  close(): void {
    if (!this.running) this.dispose();
  }

  override dispose(): void {
    this.closedValue = true;
    if (this.running) {
      void this.legacyFolderImportService.stop().catch(() => undefined);
    }
    super.dispose();
  }

  private async startFolder(folder: string): Promise<void> {
    const generation = ++this.runGeneration;
    this.showFailuresValue = false;
    this.stoppingValue = false;
    this.stateValue = {
      ...initialLegacyFolderImportState(),
      phase: 'scanning',
      folder,
    };
    this.viewEmitter.fire();

    try {
      await this.webpageService.whenSyncPaused();
      if (this.closedValue || generation !== this.runGeneration) return;

      const result = await this.legacyFolderImportService.start(folder);
      if (this.closedValue || generation !== this.runGeneration) return;

      let finalState = result;
      if (result.imported > 0) {
        if (result.firstImportedFormat) {
          this.analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
            source: 'hamsterbase_folder_import',
            format: result.firstImportedFormat,
            count_bucket: webpageSaveCountBucket(result.imported),
          });
        }
        try {
          await this.webpageService.refreshCatalog();
        } catch (cause) {
          if (!finalState.error) {
            finalState = {
              ...finalState,
              error: localize('hamsterbaseImport.refreshFailed', { reason: errorMessage(cause) }),
            };
          }
        }
      }

      if (!this.closedValue && generation === this.runGeneration) {
        this.stoppingValue = false;
        this.stateValue = finalState;
        this.viewEmitter.fire();
      }
    } catch (cause) {
      if (this.closedValue || generation !== this.runGeneration) return;
      this.stoppingValue = false;
      this.stateValue = {
        ...this.stateValue,
        phase: 'error',
        currentTitle: undefined,
        error: errorMessage(cause),
      };
      this.viewEmitter.fire();
    }
  }
}
