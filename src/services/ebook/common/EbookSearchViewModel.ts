import type { SearchHit } from '@hamsterbase-modules/ebook';
import { Emitter } from '@hamsterbase/foundation/event';
import type { EbookReaderSession } from '@/services/ebook/common/EbookReaderSession';

const SEARCH_LIMIT = 200;
const DEBOUNCE_MS = 200;

export class EbookSearchViewModel {
  private readonly changeEmitter = new Emitter<void>();
  readonly onDidChange = this.changeEmitter.event;
  private input?: HTMLInputElement;
  private cancelSearch?: () => void;
  private focusRequested = false;
  query = '';
  hits: readonly SearchHit[] = [];
  activeIndex = -1;
  searching = false;
  truncated = false;
  failed = false;

  constructor(readonly session: EbookReaderSession) {}

  readonly attachInput = (input: HTMLInputElement | null) => {
    if (!input) return;
    this.input = input;
    if (this.focusRequested) this.focus();
    let status = this.session.state.status;
    const subscription = this.session.onDidChange(() => {
      if (status === this.session.state.status) return;
      status = this.session.state.status;
      this.refresh();
    });
    this.refresh();
    return () => {
      subscription.dispose();
      this.input = undefined;
      this.resetResults();
    };
  };

  focus() {
    this.focusRequested = !this.input;
    this.input?.focus({ preventScroll: true });
    this.input?.select();
  }

  setQuery(query: string) {
    const previous = this.query;
    this.query = query;
    if (previous.trim() === query.trim()) this.changeEmitter.fire();
    else this.refresh();
  }

  jumpTo(index: number) {
    const hit = this.hits[index];
    if (!hit) return;
    this.activeIndex = index;
    this.changeEmitter.fire();
    this.session.showSearchHit(hit);
  }

  get navigation() {
    const { activeIndex, session, hits } = this;
    const selected = { current: activeIndex, previous: activeIndex - 1, next: activeIndex + 1 };
    if (!hits[activeIndex] || session.searchHitRect) return selected;
    const compare = (index: number) => session.compareToReadingPosition(hits[index]!.location);
    if (!compare(activeIndex)) return selected;

    // 翻离命中项后，以当前阅读位置为分界，上一项和下一项分别指向最近的结果。
    let start = 0;
    let end = hits.length;
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      const order = compare(mid);
      if (order === undefined) return selected;
      if (order < 0) start = mid + 1;
      else end = mid;
    }
    return { current: -1, previous: start - 1, next: start };
  }

  private resetResults() {
    this.session.showSearchHit();
    this.cancelSearch?.();
    this.cancelSearch = undefined;
    this.hits = [];
    this.activeIndex = -1;
    this.truncated = false;
    this.failed = false;
    this.searching = false;
  }

  refresh() {
    this.resetResults();
    if (this.query.trim() && this.session.state.status === 'ready') {
      this.searching = true;
      const abort = new AbortController();
      const timer = window.setTimeout(() => void this.search(abort.signal), DEBOUNCE_MS);
      this.cancelSearch = () => {
        window.clearTimeout(timer);
        abort.abort();
      };
    }
    this.changeEmitter.fire();
  }

  private async search(signal: AbortSignal) {
    const collected: SearchHit[] = [];
    let lastFlush = performance.now();
    try {
      for await (const hit of this.session.search(this.query.trim(), {
        caseSensitive: false,
        ignoreChineseScript: true,
        limit: SEARCH_LIMIT + 1,
        signal,
      })) {
        if (signal.aborted) return;
        if (collected.length >= SEARCH_LIMIT) {
          this.truncated = true;
          break;
        }
        collected.push(hit);
        const now = performance.now();
        if (collected.length === 1 || collected.length % 20 === 0 || now - lastFlush >= 60) {
          lastFlush = now;
          this.hits = [...collected];
          this.changeEmitter.fire();
        }
      }
    } catch {
      if (!signal.aborted) this.failed = true;
    } finally {
      if (!signal.aborted) {
        this.hits = collected;
        this.searching = false;
        this.cancelSearch = undefined;
        this.changeEmitter.fire();
      }
    }
  }
}
