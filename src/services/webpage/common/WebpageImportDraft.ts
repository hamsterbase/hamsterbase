import { Emitter } from '@hamsterbase/foundation/event';
import { errorMessage } from '@/base/utils/error';
import { localize } from '@/base/locales/nls';
import { extractWebpageLink, parseHttpUrl } from '@/core/webpageUrl';
import { snapshotFormat } from '@/core/snapshotFileName';
import type { WebpageId } from '@/core/domainTypes';
import type { AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import type { ClipboardLink, WebImportHost } from '@/platform/web-import/common/webImportHost';
import type { WebpageService } from './webpageService';

export type LinkImportResult = { id: WebpageId; kind: 'bookmark' | 'snapshot' | 'existing' };

/** 一个导入表单独占草稿。标题识别只接受当前 URL 的结果，手改始终优先。 */
export class WebpageImportDraft {
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  input = '';
  url = '';
  title = '';
  favorite = false;
  status: 'idle' | 'loading' | 'recognized' = 'idle';
  error = '';
  busy = false;
  readonly confirmation: boolean;
  private revision = 0;
  private titleEdited = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    readonly host: WebImportHost,
    private readonly webpages: WebpageService,
    clip?: ClipboardLink,
    private readonly analytics?: AnalyticsService,
  ) {
    this.confirmation = !!clip;
    if (clip) this.setInput(clip.url, clip.title);
  }

  get existing() {
    return this.url
      ? this.webpages.getState().items.find((item) => parseHttpUrl(item.url) === this.url)
      : undefined;
  }

  get canPaste() {
    return !this.host.native || !!this.host.native.readClipboard;
  }

  setInput(value: string, candidate?: string) {
    const link = extractWebpageLink(value);
    const changed = this.url !== (link?.url ?? '');
    this.input = link?.title ? link.url : value;
    this.url = link?.url ?? '';
    this.error = '';
    if (changed) {
      this.titleEdited = false;
      this.title = candidate || link?.title || '';
      this.status = this.title ? 'recognized' : 'idle';
      const revision = ++this.revision;
      clearTimeout(this.timer);
      if (this.host.native && link) {
        this.status = 'loading';
        this.timer = setTimeout(
          () => void this.recognize(link.url, revision),
          this.confirmation ? 0 : 350,
        );
      }
    }
    this.changed.fire();
  }

  private async recognize(url: string, revision: number) {
    const title = await this.host.native?.fetchUrlMetadata(url).catch(() => '');
    if (revision !== this.revision || this.titleEdited) return;
    if (title) this.title = title;
    this.status = this.title ? 'recognized' : 'idle';
    this.changed.fire();
  }

  setTitle(value: string) {
    this.titleEdited = true;
    this.title = value;
    this.status = 'idle';
    this.changed.fire();
  }
  setFavorite(value: boolean) {
    this.favorite = value;
    this.changed.fire();
  }

  async paste() {
    try {
      this.setInput(await this.host.paste());
    } catch {
      this.error = localize('import.pasteHint');
      this.changed.fire();
    }
  }

  async submit(snapshot: boolean): Promise<LinkImportResult | undefined> {
    if (!this.url || this.busy) return;
    this.busy = true;
    this.error = '';
    this.changed.fire();
    try {
      const result = await this.save(snapshot);
      if (result && this.host.candidate?.url === this.url) this.host.dismiss();
      return result;
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.busy = false;
      this.changed.fire();
    }
  }

  private async save(snapshot: boolean): Promise<LinkImportResult | undefined> {
    const existing = this.existing;
    const input = { url: this.url, title: this.title.trim(), isFavorite: this.favorite };
    if (!snapshot) {
      if (existing) return { id: existing.id, kind: 'existing' };
      const saved = await this.webpages.importUrl(input);
      if (!saved.duplicate) {
        this.analytics?.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
          source: this.confirmation ? 'clipboard' : 'url',
          format: 'bookmark',
          count_bucket: '1',
        });
      }
      return { id: saved.id, kind: saved.duplicate ? 'existing' : 'bookmark' };
    }
    const capture = await this.host.native?.capture(input.url);
    if (!capture) return;
    if (existing) {
      await this.webpages.upgradeBookmarkSnapshot(existing.id, capture.file);
      this.analytics?.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
        source: 'bookmark_upgrade',
        format: snapshotFormat(capture.file.name),
        count_bucket: '1',
      });
      return { id: existing.id, kind: 'snapshot' };
    }
    const url = capture.url || input.url;
    const title =
      this.titleEdited || url === input.url ? input.title || capture.title : capture.title;
    const id = await this.webpages.importCapture({ ...input, url, title }, capture.file);
    this.analytics?.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
      source: this.confirmation ? 'clipboard' : 'capture',
      format: snapshotFormat(capture.file.name),
      count_bucket: '1',
    });
    return { id, kind: 'snapshot' };
  }

  dispose() {
    clearTimeout(this.timer);
    this.revision++;
    this.changed.dispose();
  }
}
