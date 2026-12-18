import {
  configuredTranslationConnection,
  type TranslationConfig,
  type TranslationConnection,
  type TranslationMode,
  type TranslationPreferences,
} from '@hamsterbase/domain';
import { resolveTranslationTarget } from './translationConfig';
import {
  extractTranslationBlocks,
  preservesInlineCode,
  type TranslationExtraction,
  type TranslationInput,
} from '@hamsterbase-modules/webpage-reader/translation-blocks';
import { TranslationRenderer } from './translationRenderer';
import type { TranslationAnnotationActions } from './translationAnnotation';
import {
  ViewportTranslationScheduler,
  TranslationResponseError,
} from '@hamsterbase-modules/webpage-reader';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';

export interface CachedTranslation {
  text: string;
  model: string;
  translatedAt: number;
}
export type CachedBlocks = Record<string, CachedTranslation>;
export interface ArticleTranslationCache {
  read(language: string): Promise<CachedBlocks | undefined>;
  merge(language: string, delta: CachedBlocks): Promise<void>;
  clear(): Promise<void>;
}
interface TranslationReaderOptions {
  config(): TranslationConfig;
  cache(webpageId: string): ArticleTranslationCache;
  translate(
    connection: TranslationConnection,
    blocks: TranslationInput[],
    title: string,
    target: string,
    signal: AbortSignal,
  ): Promise<Map<string, string>>;
  changed(): void;
}
interface TranslationFrameOptions {
  readonly annotations?: TranslationAnnotationActions;
  /** 离开网页时，在译文仍保持当前排版时保存阅读进度。 */
  readonly onWillDetach?: () => void;
  readonly onLayoutScroll?: () => void;
}
interface ReaderArticle extends TranslationFrameOptions {
  doc: Document;
  extraction?: TranslationExtraction;
  title: string;
  cache: ArticleTranslationCache;
}

/** 每个阅读器拥有独立的会话。文档换帧时解绑，关闭翻译时保留本帧已渲染的结果。 */
export class ReaderTranslation {
  private article?: ReaderArticle;
  private renderer?: TranslationRenderer;
  private scheduler?: ViewportTranslationScheduler;
  private enabled = false;
  private restartOnAttach = false;
  private modeOverride?: TranslationMode;
  private targetOverride?: string;
  private target = '';
  private version = 0;
  private loaded = false;
  private entries: CachedBlocks = {};
  private delta: CachedBlocks = {};
  private timer?: ReturnType<typeof setTimeout>;
  private readonly pending = new Set<string>();

  constructor(private readonly options: TranslationReaderOptions) {}

  get active() {
    return this.enabled;
  }
  get mode() {
    return this.modeOverride ?? this.options.config().displayMode;
  }
  get preferredLanguage() {
    return this.targetOverride ?? this.options.config().targetLanguage;
  }
  get loading() {
    return this.enabled && (!this.loaded || this.pending.size > 0);
  }

  attach(doc: Document, webpageId: string, title: string, options?: TranslationFrameOptions) {
    this.detach();
    this.article = {
      doc,
      title,
      cache: this.options.cache(webpageId),
      ...options,
    };
    doc.addEventListener('visibilitychange', this.visibilityChanged);
    doc.defaultView?.addEventListener('pagehide', this.flush);
    this.prepare(this.restartOnAttach);
    this.restartOnAttach = false;
  }

  setOptions({ displayMode, targetLanguage }: Partial<TranslationPreferences>) {
    this.modeOverride = displayMode ?? this.modeOverride;
    this.targetOverride = targetLanguage ?? this.targetOverride;
    this.prepare();
  }

  show(restart = false) {
    this.enabled = true;
    if (!this.article && restart) this.restartOnAttach = true;
    this.prepare(restart);
  }

  off() {
    this.enabled = false;
    this.cancel();
    this.flush();
    this.renderer?.mode('off');
    this.options.changed();
  }

  /** 配置更新后终止旧请求，使用当前连接翻译未命中的段落。 */
  configChanged() {
    this.cancel();
    if (!configuredTranslationConnection(this.options.config())) this.enabled = false;
    this.prepare();
  }

  private prepare(restart = false) {
    const article = this.article;
    if (article && this.enabled) {
      const { blocks } = (article.extraction ??= extractTranslationBlocks(article.doc));
      const target = resolveTranslationTarget(this.preferredLanguage);
      if (this.target !== target || restart) {
        this.cancel();
        this.flush();
        this.target = target;
        this.loaded = false;
        this.entries = {};
        for (const block of blocks) this.renderer?.show(block.id, 'idle');
        const version = ++this.version;
        const read = restart
          ? article.cache.clear().then(() => undefined)
          : article.cache.read(target);
        void read
          .catch(() => undefined)
          .then((entries) => {
            if (version !== this.version) return;
            this.entries = {};
            for (const block of blocks) {
              const entry = entries?.[block.id];
              if (entry && preservesInlineCode(block, entry.text)) this.entries[block.id] = entry;
            }
            if (this.renderer) this.renderCached(this.renderer);
            this.loaded = true;
            this.apply();
          });
      }
    }
    this.apply();
  }

  private renderCached(renderer: TranslationRenderer) {
    for (const [id, entry] of Object.entries(this.entries)) renderer.show(id, 'ready', entry.text);
  }

  private apply() {
    const article = this.article;
    const config = this.options.config();
    const connection = configuredTranslationConnection(config);
    if (article?.extraction && this.enabled && connection) {
      const { blocks } = article.extraction;
      if (!this.renderer) {
        this.renderer = new TranslationRenderer(
          article.doc,
          blocks,
          (id) => this.scheduler?.retry(id),
          article.annotations,
          article.onLayoutScroll,
        );
        this.renderCached(this.renderer);
      }
      const renderer = this.renderer;
      renderer.mode(this.mode);
      if (this.loaded && !this.scheduler) {
        const target = this.target;
        this.scheduler = new ViewportTranslationScheduler(article.doc, {
          blocks,
          cached: (id) => Boolean(this.entries[id]?.text),
          translate: (blocks, signal) =>
            this.options.translate(connection, blocks, article.title, target, signal),
          loading: (id) => {
            this.pending.add(id);
            renderer.show(id, 'loading');
            this.options.changed();
          },
          success: (id, text) => {
            this.pending.delete(id);
            this.entries[id] = this.delta[id] = {
              text,
              model: connection.model,
              translatedAt: Date.now(),
            };
            renderer.show(id, 'ready', text);
            clearTimeout(this.timer);
            this.timer = setTimeout(() => this.flush(), 250);
            this.options.changed();
          },
          failed: (id, error) => {
            const reason =
              error instanceof TranslationResponseError
                ? localize('translation.invalidResponse')
                : errorMessage(error);
            this.pending.delete(id);
            renderer.show(id, 'error', reason + ' ');
            this.options.changed();
          },
        });
      }
    } else this.renderer?.mode('off');
    this.options.changed();
  }

  reveal(elements: HTMLElement[]) {
    this.renderer?.reveal(elements);
  }

  private readonly visibilityChanged = () => {
    if (this.article?.doc.visibilityState === 'hidden') this.flush();
  };

  private readonly flush = () => {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.article && Object.keys(this.delta).length) {
      void this.article.cache.merge(this.target, this.delta).catch(() => undefined);
      this.delta = {};
    }
  };

  private cancel() {
    this.scheduler?.dispose();
    this.scheduler = undefined;
    for (const id of this.pending) this.renderer?.show(id, 'idle');
    this.pending.clear();
  }

  detach() {
    this.article?.onWillDetach?.();
    ++this.version;
    this.cancel();
    this.flush();
    this.article?.doc.removeEventListener('visibilitychange', this.visibilityChanged);
    this.article?.doc.defaultView?.removeEventListener('pagehide', this.flush);
    this.renderer?.dispose();
    this.article?.extraction?.dispose();
    this.renderer = undefined;
    this.target = '';
    this.entries = {};
    this.loaded = false;
    this.article = undefined;
  }
  reset() {
    this.detach();
    this.enabled = false;
    this.restartOnAttach = false;
    this.modeOverride = undefined;
    this.targetOverride = undefined;
    this.options.changed();
  }
  dispose() {
    this.detach();
  }
}
