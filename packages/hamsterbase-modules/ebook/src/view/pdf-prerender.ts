import type { IndexedShard } from '../core/adapter.js';
import { releaseSection, type Section } from './section.js';

// Only detached pages live here. In scroll mode, reuse the sections already
// in the document so the text layer and decoded images are never duplicated.
export class PdfPrerender {
  private targets = new Map<string, IndexedShard>();
  private cache = new Map<string, Section>();
  private controller?: AbortController;
  private running = new Set<Promise<void>>();
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private mounted: ReadonlyMap<string, Section>,
    private load: (info: IndexedShard, signal: AbortSignal) => Promise<Section>,
    private budget: number
  ) {}

  plan(
    shards: readonly IndexedShard[],
    center: number,
    pair: boolean,
    count: number
  ) {
    this.pause();
    this.targets.clear();
    const first = pair ? center - (center % 2) : center;
    const last = pair ? first + 1 : first;
    // Alternate forward and backward, using spare slots at the book edges.
    for (
      let distance = 1;
      distance <= count && this.targets.size < count;
      distance++
    ) {
      for (const i of [last + distance, first - distance]) {
        const info = shards[i];
        if (info && this.targets.size < count) this.targets.set(info.id, info);
      }
    }
    for (const [id, section] of this.cache) {
      if (!this.targets.has(id)) {
        releaseSection(section);
        this.cache.delete(id);
      }
    }
  }

  has(id: string) {
    return this.targets.has(id);
  }

  take(id: string) {
    const section = this.cache.get(id);
    this.cache.delete(id);
    return section;
  }

  retain(id: string, section: Section) {
    if (!this.has(id)) return releaseSection(section);
    section.el.remove();
    this.cache.set(id, section);
  }

  get detached() {
    return this.cache.values();
  }

  pause() {
    clearTimeout(this.timer);
    this.controller?.abort();
    this.controller = undefined;
  }

  clear() {
    this.pause();
    this.targets.clear();
    for (const section of this.cache.values()) releaseSection(section);
    this.cache.clear();
  }

  dispose() {
    this.clear();
    return Promise.all(this.running);
  }

  queue(jumped = false) {
    this.pause();
    if (!this.targets.size) return;
    // PDFium serializes page renders. Let distant jumps settle before
    // starting speculative work that could stall the next destination.
    this.timer = setTimeout(() => {
      this.controller = new AbortController();
      const work = this.fill(this.controller.signal);
      this.running.add(work);
      void work.finally(() => this.running.delete(work));
    }, jumped ? 300 : 32);
  }

  private async fill(signal: AbortSignal) {
    for (const [id, info] of this.targets) {
      if (signal.aborted) return;
      const current = this.mounted.get(id) ?? this.cache.get(id);
      let section: Section | undefined;
      try {
        section = current ?? (await this.load(info, signal));
        if (signal.aborted) return;
        await section.tiles?.refresh(signal, 'prepare');
        if (signal.aborted) return;
        if (!current) {
          const used = [...this.mounted.values(), ...this.detached].reduce(
            (sum, s) => sum + s.bytes,
            0
          );
          if (used + section.bytes > this.budget) return;
          this.cache.set(id, section);
        }
        section = undefined;
      } catch {
        // Speculative failures are retried by normal navigation.
      } finally {
        if (!current && section) releaseSection(section);
      }
    }
  }
}
