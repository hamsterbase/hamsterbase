import { errorMessage } from '@/base/utils/error';
import { localize } from '@/base/locales/nls';
import {
  preservesInlineCode,
  type TranslationBlock,
  type TranslationInput,
} from '@hamsterbase-vendor/translation-blocks';

/** 仅协议错误触发按段重试。认证、配额和网络错误留给读者主动重试。 */
export class TranslationResponseError extends Error {
  constructor() {
    super(localize('translation.invalidResponse'));
  }
}

export type TranslateBatch = (
  blocks: TranslationInput[],
  signal: AbortSignal,
) => Promise<Map<string, string>>;

interface SchedulerOptions {
  blocks: readonly TranslationBlock[];
  cached(id: string): boolean;
  translate: TranslateBatch;
  loading(id: string): void;
  success(id: string, text: string): void;
  failed(id: string, reason: string): void;
}

export class ViewportTranslationScheduler {
  private readonly abort = new AbortController();
  private readonly visible = new Set<Element>();
  private readonly handled = new Set<string>();
  private readonly observer: IntersectionObserver;
  private running = 0;

  constructor(
    private readonly doc: Document,
    private readonly options: SchedulerOptions,
  ) {
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) this.visible.add(entry.target);
          else this.visible.delete(entry.target);
        }
        this.pump();
      },
      { root: doc, rootMargin: '600px 0px' },
    );
    for (const block of options.blocks)
      if (!options.cached(block.id)) this.observer.observe(block.source);
  }

  retry(id: string) {
    this.handled.delete(id);
    const block = this.options.blocks.find((item) => item.id === id);
    if (block) this.visible.add(block.source);
    this.pump();
  }

  private nextBatch() {
    const candidates = this.options.blocks.filter(
      (block) =>
        this.visible.has(block.source) &&
        !this.handled.has(block.id) &&
        !this.options.cached(block.id),
    );
    if (!candidates.length) return [];
    const height = this.doc.documentElement.clientHeight;
    const first = candidates.findIndex(({ source }) => {
      const rect = source.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < height;
    });
    const start = Math.max(0, first);
    const batch: TranslationBlock[] = [];
    let length = 0;
    for (const block of candidates.slice(start)) {
      if (this.handled.has(block.id)) continue;
      if (batch.length && (batch.length >= 8 || length + block.text.length > 1500)) break;
      batch.push(block);
      this.handled.add(block.id);
      length += block.text.length;
      if (batch.length >= 3 && length >= 800) break;
    }
    return batch;
  }

  private pump() {
    while (!this.abort.signal.aborted && this.running < 2) {
      const batch = this.nextBatch();
      if (!batch.length) break;
      this.running++;
      for (const block of batch) this.options.loading(block.id);
      void this.run(batch).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async run(batch: TranslationBlock[]) {
    const signal = this.abort.signal;
    try {
      let results: Map<string, string>;
      try {
        results = await this.options.translate(
          batch.map(({ id, text }) => ({ id, text })),
          signal,
        );
      } catch (error) {
        if (!(error instanceof TranslationResponseError) || batch.length === 1) throw error;
        results = new Map();
      }
      if (signal.aborted) return;
      const missing = [];
      for (const block of batch) {
        const text = results.get(block.id);
        if (text && preservesInlineCode(block, text)) this.options.success(block.id, text);
        else missing.push(block);
      }
      if (batch.length === 1 && missing.length) throw new TranslationResponseError();
      for (const block of missing) {
        if (signal.aborted) return;
        await this.run([block]);
      }
    } catch (error) {
      if (!signal.aborted)
        for (const block of batch) this.options.failed(block.id, errorMessage(error));
    }
  }

  dispose() {
    this.abort.abort();
    this.observer.disconnect();
    this.visible.clear();
  }
}
