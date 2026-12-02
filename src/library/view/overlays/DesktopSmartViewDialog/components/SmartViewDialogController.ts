import {
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { RunOnceScheduler } from '@hamsterbase/foundation/async';
import { toDisposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { evaluateSmartView, type ViewMatches } from '@/core/filter/evaluateSmartView';
import { ruleStarters, smartViewAiPrompt } from '@/core/filter/webpageRules';
import {
  SMART_VIEW_SCHEMA_VERSION,
  type SmartView,
  type SmartViewInput,
} from '@/core/smartViewModels';
import {
  ISmartViewService,
  type SmartViewService,
} from '@/services/smart-view/common/smartViewService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import { DELETE_SMART_VIEW_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import { desktopWebpageListPath } from '@/library/services/desktop-routes/desktopRoutes';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import {
  INavigationService,
  type NavigationService,
} from '@/library/workbench/navigation/navigationService';
import { DesktopOverlayController } from '@/library/workbench/overlay/DesktopOverlayController';
import {
  IDesktopOverlayService,
  type DesktopOverlayInitOptions,
  type DesktopOverlayService,
} from '@/library/workbench/overlay/desktopOverlayService';

type SmartViewDraft = Pick<SmartViewInput, 'name' | 'description' | 'rule'>;

export class SmartViewDialogController extends DesktopOverlayController {
  draft: SmartViewDraft;
  matches: ViewMatches;
  total = 0;
  busy = false;
  copied = false;
  error?: string;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly matchTimer = this._register(
    new RunOnceScheduler(() => {
      this.matches = this.evaluate();
      this.emit();
    }, 0),
  );
  private items?: ReturnType<WebpageService['getState']>['items'];
  constructor(
    init: DesktopOverlayInitOptions,
    readonly original: SmartView | undefined,
    @IDesktopOverlayService overlays: DesktopOverlayService,
    @IClipboardService private readonly clipboard: ClipboardService,
    @ISmartViewService private readonly views: SmartViewService,
    @IWebpageService private readonly webpages: WebpageService,
    @ICommandService private readonly commands: ICommandService,
    @INavigationService private readonly navigation: NavigationService,
  ) {
    super(init, overlays);
    this.draft = {
      name: original?.name ?? '',
      description: original?.description ?? '',
      rule: original?.rule ?? '',
    };
    this.matches = this.evaluate();
    this._register(
      webpages.onDidChange(() => {
        if (this.items !== webpages.getState().items) {
          this.matches = this.evaluate();
          this.emit();
        }
      }),
    );
    this._register(
      views.onDidChange(() => {
        if (!original) return;
        const current = views.getState().views.find((view) => view.id === original.id);
        if (!current || current.schemaVersion > SMART_VIEW_SCHEMA_VERSION) this.dispose();
      }),
    );
    this._register(toDisposable(() => clearTimeout(this.timer)));
  }
  private evaluate() {
    this.items = this.webpages.getState().items;
    this.total = this.items.length;
    const matches = evaluateSmartView(
      {
        schemaVersion: SMART_VIEW_SCHEMA_VERSION,
        rule: this.draft.rule,
        sortBy: this.original?.sortBy,
        sortOrder: this.original?.sortOrder,
      },
      this.items,
    );
    if (matches.refreshAt !== undefined) {
      this.matchTimer.schedule(Math.max(0, matches.refreshAt - Date.now()));
    } else this.matchTimer.cancel();
    return matches;
  }
  edit(patch: Partial<SmartViewDraft>) {
    if (this.busy) return;
    this.draft = { ...this.draft, ...patch };
    this.error = undefined;
    if (patch.rule !== undefined) this.matches = this.evaluate();
    this.emit();
  }
  applyStarter(starter: (typeof ruleStarters)[number]) {
    this.edit({
      rule: starter.rule,
      name: this.draft.name.trim() ? this.draft.name : localize(starter.name),
    });
  }
  async copyPrompt() {
    try {
      await this.clipboard.writeText(smartViewAiPrompt());
      if (this.disposed) return;
      this.copied = true;
      this.emit();
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.copied = false;
        this.emit();
      }, 2000);
      await this.commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('view.copiedPrompt'),
        variant: 'success',
      });
    } catch (error) {
      this.error = errorMessage(error);
      this.emit();
    }
  }
  delete() {
    if (this.original && !this.busy)
      void this.commands.executeCommand(DELETE_SMART_VIEW_COMMAND_ID, this.original.id);
  }
  async save() {
    if (this.busy || this.disposed || this.matches.status !== 'ok') return;
    this.busy = true;
    this.error = undefined;
    this.emit();
    try {
      if (this.original) {
        const patch: Partial<Record<keyof SmartViewDraft, string>> = {};
        for (const key of ['name', 'description', 'rule'] as const)
          if (this.original[key] !== this.draft[key]) patch[key] = this.draft[key];
        if (Object.keys(patch).length) await this.views.updateView(this.original.id, patch);
      } else {
        const { name, description, rule } = this.draft;
        const id = await this.views.createView({ name, description, rule });
        this.navigation.navigate(desktopWebpageListPath({ kind: 'view', viewId: id }));
      }
      this.dispose();
    } catch (error) {
      this.error = errorMessage(error);
      this.busy = false;
      this.emit();
    }
  }
}
