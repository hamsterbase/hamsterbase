import { WebpageImportDraft } from '@/services/webpage/common/WebpageImportDraft';
import { snapshotFormat } from '@/core/snapshotFileName';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  webpageSaveCountBucket,
} from '@/platform/analytics/common/analyticsEvents';
import {
  IWebImportHost,
  type WebImportHost,
  type ClipboardLink,
} from '@/platform/web-import/common/webImportHost';
import { localize } from '@/base/locales/nls';
import {
  FREE_WEBPAGE_LIMIT,
  IWebpageService,
  type WebpageService,
} from '@/services/webpage/common/webpageService';
import { IAccountService, type AccountService } from '@/services/account/common/accountService';
import type { WebpageImportItem } from '@/services/webpage/common/webpageService';
import {
  IDesktopOverlayService,
  type DesktopOverlayInitOptions,
  type DesktopOverlayService,
} from '@/library/workbench/overlay/desktopOverlayService';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { DesktopOverlayController } from '@/library/workbench/overlay/DesktopOverlayController';
import { SnapshotDocument } from '@hamsterbase-vendor/snapshot-to-html';
import { Event } from '@hamsterbase/foundation/event';

export const DESKTOP_UPLOAD_DIALOG_ID = 'desktop-upload-dialog';

export type DesktopUploadDraftStatus =
  | 'parsing'
  | 'ready'
  | 'uploading'
  | 'done'
  | 'ignored'
  | 'error';

interface Draft {
  readonly key: string;
  readonly file: File;
  title: string;
  url: string;
  status: DesktopUploadDraftStatus;
  error?: string;
  contentId?: string;
  existingDuplicate?: boolean;
  restoresWebpage?: boolean;
}

export type DesktopUploadDraft = Readonly<Draft>;

export class DesktopUploadDialogController extends DesktopOverlayController {
  static create(instantiationService: IInstantiationService, clip?: ClipboardLink): void {
    const desktopOverlayService = instantiationService.invokeFunction((accessor) =>
      accessor.get(IDesktopOverlayService),
    );
    desktopOverlayService.createOverlay('dialog', DESKTOP_UPLOAD_DIALOG_ID, (options) =>
      instantiationService.createInstance(DesktopUploadDialogController, options, clip),
    );
  }

  tab: 'files' | 'link';
  readonly link: WebpageImportDraft;

  setTab(tab: 'files' | 'link') {
    if (!this.busy) {
      this.tab = tab;
      this.emit();
    }
  }

  private readonly draftsValue: Draft[] = [];
  private nextDraftIdValue = 0;
  private editingKeyValue: string | undefined;
  private busyValue = false;
  private errorValue: string | undefined;
  private noticeValue: string | undefined;
  private readonly openedOverLimit: boolean;
  readonly onDidChange: Event<void>;

  constructor(
    options: DesktopOverlayInitOptions,
    clip: ClipboardLink | undefined,
    @IWebImportHost host: WebImportHost,
    @IDesktopOverlayService desktopOverlayService: DesktopOverlayService,
    @IWebpageService private readonly webpageService: WebpageService,
    @IAccountService private readonly accounts: AccountService,
    @IAnalyticsService private readonly analytics: AnalyticsService,
  ) {
    super(options, desktopOverlayService);
    this.link = this._register(new WebpageImportDraft(host, webpageService, clip, analytics));
    this.tab = clip ? 'link' : 'files';
    this.openedOverLimit = webpageService.getState().items.length > FREE_WEBPAGE_LIMIT;
    if (this.limitReached) {
      this.analytics.track(ANALYTICS_EVENTS.FREE_LIMIT_REACHED, { source: 'upload_dialog' });
    }
    this.onDidChange = Event.any(
      this.onStatusChange,
      accounts.onDidChange,
      this.link.onDidChange,
      webpageService.onDidChange,
    );
  }

  get limitReached(): boolean {
    return this.openedOverLimit && this.accounts.account?.allProductsUnlocked !== true;
  }

  get drafts(): readonly DesktopUploadDraft[] {
    return this.draftsValue;
  }

  get importableCount(): number {
    return this.draftsValue.filter((draft) => draft.status === 'ready').length;
  }

  get parsing(): boolean {
    return this.draftsValue.some((draft) => draft.status === 'parsing');
  }

  get editingKey(): string | undefined {
    return this.editingKeyValue;
  }

  get busy(): boolean {
    return this.busyValue || this.link.busy;
  }

  get error(): string | undefined {
    return this.errorValue;
  }

  get notice(): string | undefined {
    return this.noticeValue;
  }

  addFiles(incoming: FileList | readonly File[]): void {
    if (this.busyValue) return;
    const added: Draft[] = [];
    for (const file of Array.from(incoming)) {
      added.push({
        key: `${file.name}:${this.nextDraftIdValue++}`,
        file,
        title: fallbackTitle(file.name),
        url: '',
        status: 'parsing',
      });
    }
    if (added.length === 0) return;
    this.draftsValue.push(...added);
    this.errorValue = undefined;
    this.noticeValue = undefined;
    this.emit();
    for (const draft of added) void this.parseDraft(draft);
  }

  remove(key: string): void {
    if (this.busyValue) return;
    const index = this.draftsValue.findIndex((draft) => draft.key === key);
    if (index < 0) return;
    this.draftsValue.splice(index, 1);
    this.markDuplicates();
    if (this.editingKeyValue === key) this.editingKeyValue = undefined;
    this.noticeValue = undefined;
    this.emit();
  }

  edit(key: string): void {
    if (this.busyValue) return;
    const draft = this.draftsValue.find((item) => item.key === key);
    if (!draft || draft.status !== 'ready' || draft.restoresWebpage) return;
    this.editingKeyValue = key;
    this.emit();
  }

  finishEditing(): void {
    if (!this.editingKeyValue) return;
    this.editingKeyValue = undefined;
    this.emit();
  }

  updateMetadata(key: string, change: { readonly title?: string; readonly url?: string }): void {
    if (this.busyValue) return;
    const draft = this.draftsValue.find((item) => item.key === key);
    if (draft?.status !== 'ready' || draft.restoresWebpage) return;
    Object.assign(draft, change);
    this.emit();
  }

  async upload(): Promise<void> {
    if (this.busyValue || this.parsing || this.limitReached) return;
    const candidates = this.draftsValue.filter((draft) => draft.status === 'ready');
    if (candidates.length === 0) return;
    this.busyValue = true;
    this.editingKeyValue = undefined;
    this.errorValue = undefined;
    this.noticeValue = undefined;
    this.setDraftStatus(candidates, 'uploading');
    this.emit();
    try {
      const results = await this.webpageService.importFiles(
        candidates.map(({ file, title, url }) => ({ file, title, url })),
      );
      const savedCandidates = candidates.filter((_, index) => results[index]?.status === 'done');
      if (savedCandidates.length > 0) {
        this.analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
          source: 'file',
          format: snapshotFormat(savedCandidates[0]!.file.name),
          count_bucket: webpageSaveCountBucket(savedCandidates.length),
        });
      }
      if (this.disposed) return;
      this.applyResults(candidates, results);
      const ignored = results.filter((item) => item.status === 'ignored').length;
      const failed = results.filter((item) => item.status === 'error').length;
      if (ignored === 0 && failed === 0 && this.importableCount === 0) {
        this.dispose();
        return;
      }
      if (ignored > 0) {
        this.noticeValue = localize('upload.duplicatesIgnored', { count: ignored });
      }
      if (failed > 0) this.errorValue = localize('upload.failedCount', { count: failed });
    } catch (error) {
      this.setDraftStatus(candidates, 'ready');
      this.errorValue = error instanceof Error ? error.message : localize('upload.failed');
    } finally {
      this.busyValue = false;
      this.emit();
    }
  }

  close(): void {
    if (!this.busy) this.dispose();
  }

  private async parseDraft(draft: Draft): Promise<void> {
    try {
      const checked = await this.webpageService.checkImportFile(draft.file);
      if (checked.restore) {
        draft.title = checked.restore.title;
        draft.url = checked.restore.url;
        draft.restoresWebpage = true;
      } else {
        const parsed = await SnapshotDocument.parseMetadata(draft.file);
        draft.title = parsed.title.trim() || fallbackTitle(draft.file.name);
        draft.url = parsed.link?.trim() ?? '';
      }
      draft.contentId = checked.contentId;
      draft.existingDuplicate = checked.duplicate;
      draft.status = 'ready';
    } catch (error) {
      draft.status = 'error';
      draft.error = error instanceof Error ? error.message : localize('upload.failed');
    }
    if (this.disposed || !this.draftsValue.includes(draft)) return;
    this.markDuplicates();
    this.emit();
  }

  private markDuplicates(): void {
    const seen = new Set<string>();
    for (const draft of this.draftsValue) {
      if (draft.contentId && draft.status === 'done') seen.add(draft.contentId);
      if (!draft.contentId || (draft.status !== 'ready' && draft.status !== 'ignored')) continue;
      const duplicate = draft.existingDuplicate || seen.has(draft.contentId);
      seen.add(draft.contentId);
      draft.status = duplicate ? 'ignored' : 'ready';
    }
  }

  private setDraftStatus(drafts: readonly Draft[], status: DesktopUploadDraftStatus): void {
    for (const draft of drafts) {
      draft.status = status;
      draft.error = undefined;
    }
  }

  private applyResults(candidates: readonly Draft[], results: readonly WebpageImportItem[]): void {
    for (const [index, draft] of candidates.entries()) {
      const result = results[index];
      if (result?.status === 'ignored') {
        draft.status = 'ignored';
        draft.existingDuplicate = true;
      } else if (result?.status === 'done') {
        draft.status = 'done';
      } else {
        draft.status = 'error';
        draft.error = result?.error ?? localize('upload.failed');
      }
    }
  }
}

function fallbackTitle(fileName: string): string {
  return fileName.replace(/\.(?:html?|mhtml|webarchive)$/i, '') || fileName;
}
