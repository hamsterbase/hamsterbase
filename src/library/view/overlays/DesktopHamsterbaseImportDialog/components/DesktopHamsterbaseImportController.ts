import {
  ANALYTICS_EVENTS,
  webpageSaveCountBucket,
} from '@/platform/analytics/common/analyticsEvents';
import { parseHttpUrl } from '@hamsterbase/domain';
import { localize } from '@/base/locales/nls';
import {
  DesktopOverlayController,
  IDesktopOverlayService,
  type DesktopOverlayInitOptions,
  type DesktopOverlayService,
} from '@hamsterbase/workbench';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import { HamsterbaseImportSession } from '@hamsterbase/importers';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import { Emitter, Event } from '@hamsterbase/foundation/event';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';

export const DESKTOP_HAMSTERBASE_IMPORT_DIALOG_ID = 'desktop-hamsterbase-import-dialog';

export interface HamsterbaseImportFieldErrors {
  readonly url?: string;
  readonly apiKey?: string;
}

/**
 * 桌面端旧版 HamsterBase 自动导入弹窗控制器。
 * 复用 HamsterbaseImportSession 管理同步暂停/恢复与批量导入状态，同时持有表单校验与失败列表展开态。
 */
export class DesktopHamsterbaseImportController extends DesktopOverlayController {
  static create(instantiationService: IInstantiationService): void {
    const desktopOverlayService = instantiationService.invokeFunction((accessor) =>
      accessor.get(IDesktopOverlayService),
    );
    desktopOverlayService.createOverlay('dialog', DESKTOP_HAMSTERBASE_IMPORT_DIALOG_ID, (options) =>
      instantiationService.createInstance(DesktopHamsterbaseImportController, options),
    );
  }

  private readonly viewEmitter = this._register(new Emitter<void>());
  private fieldErrorsValue: HamsterbaseImportFieldErrors = {};
  private showFailuresValue = false;

  readonly session: HamsterbaseImportSession;
  readonly onDidChange: Event<void>;

  constructor(
    options: DesktopOverlayInitOptions,
    @IDesktopOverlayService desktopOverlayService: DesktopOverlayService,
    @IWebpageService webpageService: WebpageService,
    @IAnalyticsService analytics: AnalyticsService,
  ) {
    super(options, desktopOverlayService);
    this.session = this._register(
      new HamsterbaseImportSession(webpageService, (format, count) => {
        analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
          source: 'hamsterbase_import',
          format,
          count_bucket: webpageSaveCountBucket(count),
        });
      }),
    );
    this.onDidChange = Event.any(
      this.onStatusChange,
      this.session.onDidChange,
      this.viewEmitter.event,
    );
  }

  get fieldErrors(): HamsterbaseImportFieldErrors {
    return this.fieldErrorsValue;
  }

  get showFailures(): boolean {
    return this.showFailuresValue;
  }

  setUrl(value: string): void {
    if (this.fieldErrorsValue.url) {
      this.fieldErrorsValue = { ...this.fieldErrorsValue, url: undefined };
    }
    this.session.setUrl(value);
  }

  setApiKey(value: string): void {
    if (this.fieldErrorsValue.apiKey) {
      this.fieldErrorsValue = { ...this.fieldErrorsValue, apiKey: undefined };
    }
    this.session.setApiKey(value);
  }

  toggleFailures(): void {
    this.showFailuresValue = !this.showFailuresValue;
    this.viewEmitter.fire();
  }

  /** 校验输入并启动导入；返回首个出错字段以便视图将焦点移过去。 */
  submit(): 'url' | 'apiKey' | undefined {
    if (this.session.running) return undefined;
    const urlError = parseHttpUrl(this.session.url)
      ? undefined
      : localize('hamsterbaseImport.invalidUrl');
    const apiKeyError = this.session.apiKey.trim()
      ? undefined
      : localize('hamsterbaseImport.missingApiKey');
    if (urlError || apiKeyError) {
      this.fieldErrorsValue = { url: urlError, apiKey: apiKeyError };
      this.viewEmitter.fire();
      return urlError ? 'url' : 'apiKey';
    }
    this.fieldErrorsValue = {};
    this.showFailuresValue = false;
    this.viewEmitter.fire();
    void this.session.startImport();
    return undefined;
  }

  close(): void {
    if (!this.session.running) this.dispose();
  }
}
