import { extractWebpageLink } from '@hamsterbase/domain';
import { Emitter } from '@hamsterbase/foundation/event';
import { localize } from '@/base/locales/nls';
import type { ClipboardLink, WebImportHost, WebImportNative } from '../common/webImportHost';

const enabledKey = 'hamsterbase.clipboardImportEnabled';
const handledKey = 'hamsterbase.clipboardImportToken';

export class BrowserWebImportHost implements WebImportHost {
  declare readonly _serviceBrand: undefined;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  candidate?: ClipboardLink;
  private observed?: string;
  private revision = 0;

  constructor(readonly native?: WebImportNative) {}

  get enabled() {
    return !!this.native?.readClipboard && localStorage.getItem(enabledKey) === 'true';
  }

  setEnabled(enabled: boolean) {
    if (!this.native?.readClipboard) return;
    this.revision++;
    localStorage.setItem(enabledKey, String(enabled));
    this.candidate = undefined;
    this.observed = undefined;
    this.changed.fire();
    if (enabled) void this.checkClipboard();
  }

  async checkClipboard() {
    if (!this.native?.readClipboard || !this.enabled) return;
    const revision = ++this.revision;
    try {
      const clip = await this.native.readClipboard(
        this.observed ?? localStorage.getItem(handledKey) ?? undefined,
      );
      if (revision !== this.revision || !clip.token) return;
      this.observed = clip.token;
      const link = clip.text && extractWebpageLink(clip.text);
      this.candidate =
        link && clip.token !== localStorage.getItem(handledKey)
          ? { ...link, token: clip.token }
          : undefined;
      this.changed.fire();
    } catch {
      /* 系统拒绝读取时仍允许使用手动导入。 */
    }
  }

  dismiss() {
    if (this.candidate) localStorage.setItem(handledKey, this.candidate.token);
    this.candidate = undefined;
    this.changed.fire();
  }

  async copy(text: string) {
    if (!this.native) return navigator.clipboard.writeText(text);
    const { token } = await this.native.copy(text);
    this.revision++;
    this.observed = token;
    if (token) localStorage.setItem(handledKey, token);
    this.candidate = undefined;
    this.changed.fire();
  }

  async paste() {
    if (!this.native) return navigator.clipboard.readText();
    if (!this.native.readClipboard) throw new Error(localize('import.pasteHint'));
    return (await this.native.readClipboard(undefined, true)).text ?? '';
  }
}
