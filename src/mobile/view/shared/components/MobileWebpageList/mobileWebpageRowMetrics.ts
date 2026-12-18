import { getCurrentLocale } from '@/base/locales/common/locale';
import type { WebpageSearchHit } from '@/services/webpage/common/webpageService';
import {
  layout,
  prepare,
  setLocale as setPretextLocale,
  type PreparedText,
} from '@chenglou/pretext';

export type MobileWebpageListVariant = 'default' | 'search';

export interface VirtualRange {
  readonly startIndex: number;
  readonly stopIndex: number;
}

// Blink/WebKit 布局引擎以 1/64px 为单位向下取整行高，保持同精度避免多行累积产生亚像素偏移。
const layoutUnit = (value: number): number => Math.floor(value * 64) / 64;

const LIST_HORIZONTAL_INSET = 32;
// 与 .m-article-title-row / .m-unopened-dot 一致：6px 圆点 + 7px 间距，作为 flex 兄弟缩减标题全部行宽。
const UNOPENED_DOT_WIDTH = 13;
const META_LINE_HEIGHT = layoutUnit(12 * 1.35);

const DEFAULT_TITLE_FONT_SIZE = 14.5;
const DEFAULT_TITLE_LINE_HEIGHT = layoutUnit(DEFAULT_TITLE_FONT_SIZE * 1.4);
const DEFAULT_TITLE_LETTER_SPACING = -DEFAULT_TITLE_FONT_SIZE * 0.01;
const DEFAULT_TITLE_MAX_LINES = 2;
// 与 .m-article-link 一致：上下内边距 22 + 间距 3 + 元信息行高。
const DEFAULT_BASE_HEIGHT = 22 + 3 + META_LINE_HEIGHT;

const SEARCH_TITLE_FONT_SIZE = 15;
const SEARCH_TITLE_LINE_HEIGHT = layoutUnit(SEARCH_TITLE_FONT_SIZE * 1.42);
const SEARCH_TITLE_LETTER_SPACING = -SEARCH_TITLE_FONT_SIZE * 0.01;
const SEARCH_TITLE_MAX_LINES = 2;
// 与 .m-search-results .m-article-link 一致：上下内边距 24 + 间距 4 + 元信息行高。
const SEARCH_BASE_HEIGHT = 24 + 4 + META_LINE_HEIGHT;

const SEARCH_SNIPPET_FONT_SIZE = 13;
const SEARCH_SNIPPET_LINE_HEIGHT = layoutUnit(SEARCH_SNIPPET_FONT_SIZE * 1.55);
const SEARCH_SNIPPET_MAX_LINES = 3;
// 与 .m-search-results .m-article-snippet 一致：左内边距 9 + 左边框 2；顶部额外占位为 gap 4 + margin-top 2。
const SEARCH_SNIPPET_HORIZONTAL_INSET = 11;
const SEARCH_SNIPPET_VERTICAL_OFFSET = 6;

const DEFAULT_SNIPPET_FONT_SIZE = 13;
const DEFAULT_SNIPPET_LINE_HEIGHT = layoutUnit(DEFAULT_SNIPPET_FONT_SIZE * 1.45);
const DEFAULT_SNIPPET_MAX_LINES = 2;
const DEFAULT_SNIPPET_VERTICAL_OFFSET = 3;

const MAX_PREPARED_CACHE = 4000;

/** 移动端网页虚拟列表的行高测量：字号、字重、行高、字距与内边距必须与 mobile.css 保持一致。 */
export class MobileWebpageRowMetrics {
  private appliedLocale: string | undefined;
  private fontFamily: string | undefined;
  private readonly prepared = new Map<string, PreparedText>();

  measureRowHeight(
    item: WebpageSearchHit,
    listWidth: number,
    variant: MobileWebpageListVariant,
  ): number {
    this.syncLocale();
    const contentWidth = Math.max(0, listWidth - LIST_HORIZONTAL_INSET);
    if (contentWidth <= 0) {
      return this.fallbackHeight(item, variant);
    }

    const titleWidth = item.isOpened
      ? contentWidth
      : Math.max(1, contentWidth - UNOPENED_DOT_WIDTH);
    const titleWeight = item.isRead ? 400 : 500;

    if (variant === 'search') {
      const titleLines = this.measureClampedLines(
        item.title,
        titleWeight,
        SEARCH_TITLE_FONT_SIZE,
        SEARCH_TITLE_LETTER_SPACING,
        titleWidth,
        SEARCH_TITLE_MAX_LINES,
      );
      const snippetHeight = item.snippet
        ? SEARCH_SNIPPET_VERTICAL_OFFSET +
          this.measureClampedLines(
            item.snippet,
            400,
            SEARCH_SNIPPET_FONT_SIZE,
            0,
            Math.max(1, contentWidth - SEARCH_SNIPPET_HORIZONTAL_INSET),
            SEARCH_SNIPPET_MAX_LINES,
          ) *
            SEARCH_SNIPPET_LINE_HEIGHT
        : 0;
      return SEARCH_BASE_HEIGHT + titleLines * SEARCH_TITLE_LINE_HEIGHT + snippetHeight;
    }

    const titleLines = this.measureClampedLines(
      item.title,
      titleWeight,
      DEFAULT_TITLE_FONT_SIZE,
      DEFAULT_TITLE_LETTER_SPACING,
      titleWidth,
      DEFAULT_TITLE_MAX_LINES,
    );
    const snippetHeight = item.snippet
      ? DEFAULT_SNIPPET_VERTICAL_OFFSET +
        this.measureClampedLines(
          item.snippet,
          400,
          DEFAULT_SNIPPET_FONT_SIZE,
          0,
          contentWidth,
          DEFAULT_SNIPPET_MAX_LINES,
        ) *
          DEFAULT_SNIPPET_LINE_HEIGHT
      : 0;
    return DEFAULT_BASE_HEIGHT + titleLines * DEFAULT_TITLE_LINE_HEIGHT + snippetHeight;
  }

  private fallbackHeight(item: WebpageSearchHit, variant: MobileWebpageListVariant): number {
    if (variant === 'search') {
      const snippetHeight = item.snippet
        ? SEARCH_SNIPPET_VERTICAL_OFFSET + SEARCH_SNIPPET_MAX_LINES * SEARCH_SNIPPET_LINE_HEIGHT
        : 0;
      return SEARCH_BASE_HEIGHT + SEARCH_TITLE_MAX_LINES * SEARCH_TITLE_LINE_HEIGHT + snippetHeight;
    }
    const snippetHeight = item.snippet
      ? DEFAULT_SNIPPET_VERTICAL_OFFSET + DEFAULT_SNIPPET_MAX_LINES * DEFAULT_SNIPPET_LINE_HEIGHT
      : 0;
    return (
      DEFAULT_BASE_HEIGHT + DEFAULT_TITLE_MAX_LINES * DEFAULT_TITLE_LINE_HEIGHT + snippetHeight
    );
  }

  private measureClampedLines(
    text: string,
    weight: number,
    fontSize: number,
    letterSpacing: number,
    maxWidth: number,
    maxLines: number,
  ): number {
    if (!text) return 1;
    const prepared = this.prepareText(text, weight, fontSize, letterSpacing);
    const result = layout(prepared, maxWidth, 1);
    return Math.min(maxLines, Math.max(1, result.lineCount));
  }

  private prepareText(
    text: string,
    weight: number,
    fontSize: number,
    letterSpacing: number,
  ): PreparedText {
    const family = this.resolveFontFamily();
    const font = `${weight} ${fontSize}px ${family}`;
    const key = `${font}\0${letterSpacing}\0${text}`;
    const cached = this.prepared.get(key);
    if (cached) return cached;
    if (this.prepared.size >= MAX_PREPARED_CACHE) {
      this.prepared.clear();
    }
    const prepared =
      letterSpacing !== 0 ? prepare(text, font, { letterSpacing }) : prepare(text, font);
    this.prepared.set(key, prepared);
    return prepared;
  }

  private syncLocale(): void {
    const locale = getCurrentLocale();
    if (this.appliedLocale === locale) return;
    setPretextLocale(locale);
    this.appliedLocale = locale;
    this.prepared.clear();
  }

  /** 读取移动端界面字体变量，保证测量与渲染一致；样式未就绪时不缓存。 */
  private resolveFontFamily(): string {
    if (this.fontFamily) return this.fontFamily;
    if (typeof document === 'undefined') return 'sans-serif';
    const rootStyle = getComputedStyle(document.documentElement);
    const family =
      rootStyle.getPropertyValue('--m-font-ui').trim() ||
      rootStyle.getPropertyValue('--hb-font-ui').trim();
    if (!family) return 'sans-serif';
    this.fontFamily = family;
    return family;
  }
}

export const sharedMobileWebpageRowMetrics = new MobileWebpageRowMetrics();

/** 惰性前缀和缓存：仅测量滚动位置及可见范围之前所需的行，大资料库首屏无需全量计算。 */
export class MobileWebpageListBounds {
  private readonly offsets: number[] = [];
  private readonly sizes: number[] = [];

  constructor(
    private readonly metrics: MobileWebpageRowMetrics,
    private readonly items: readonly WebpageSearchHit[],
    private readonly listWidth: number,
    private readonly variant: MobileWebpageListVariant,
  ) {}

  getRowBounds(index: number): { readonly offset: number; readonly size: number } {
    this.ensureMeasured(index);
    return { offset: this.offsets[index]!, size: this.sizes[index]! };
  }

  getEstimatedTotalHeight(): number {
    const count = this.items.length;
    if (count === 0) return 0;
    if (this.sizes.length === 0) this.ensureMeasured(0);
    const measured = this.sizes.length;
    const measuredHeight = this.offsets[measured - 1]! + this.sizes[measured - 1]!;
    if (measured === count) return measuredHeight;
    return (measuredHeight / measured) * count;
  }

  getVisibleRange(
    scrollTop: number,
    listOffsetTop: number,
    viewportHeight: number,
    overscanCount: number,
  ): VirtualRange {
    const count = this.items.length;
    if (count === 0) return { startIndex: 0, stopIndex: -1 };

    let relativeTop = Math.max(0, scrollTop - listOffsetTop);
    let visibleStart = this.findStartIndex(relativeTop);
    // 列表缩短且旧 scrollTop 超过新总高时，回退到新列表底部可见区域，避免首帧只渲染尾部几行。
    if (this.sizes.length === count) {
      const exactTotal = this.offsets[count - 1]! + this.sizes[count - 1]!;
      const maxTop = Math.max(0, exactTotal - viewportHeight);
      if (relativeTop > maxTop) {
        relativeTop = maxTop;
        visibleStart = this.findStartIndex(relativeTop);
      }
    }

    const relativeBottom = Math.max(relativeTop, relativeTop + viewportHeight);
    let visibleStop = visibleStart;
    while (visibleStop < count - 1) {
      this.ensureMeasured(visibleStop);
      if (this.offsets[visibleStop]! + this.sizes[visibleStop]! >= relativeBottom) break;
      visibleStop += 1;
    }

    const startIndex = Math.max(0, visibleStart - overscanCount);
    const stopIndex = Math.min(count - 1, visibleStop + overscanCount);
    this.ensureMeasured(stopIndex);
    return { startIndex, stopIndex };
  }

  private findStartIndex(relativeTop: number): number {
    const count = this.items.length;
    const measured = this.sizes.length;
    if (measured > 0 && this.offsets[measured - 1]! + this.sizes[measured - 1]! > relativeTop) {
      let low = 0;
      let high = measured - 1;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (this.offsets[mid]! + this.sizes[mid]! > relativeTop) high = mid;
        else low = mid + 1;
      }
      return low;
    }
    let index = Math.max(0, measured - 1);
    while (index < count - 1) {
      this.ensureMeasured(index);
      if (this.offsets[index]! + this.sizes[index]! > relativeTop) break;
      index += 1;
    }
    return index;
  }

  private ensureMeasured(targetIndex: number): void {
    const limit = Math.min(targetIndex, this.items.length - 1);
    while (this.sizes.length <= limit) {
      const index = this.sizes.length;
      const offset = index === 0 ? 0 : this.offsets[index - 1]! + this.sizes[index - 1]!;
      const size = this.metrics.measureRowHeight(this.items[index]!, this.listWidth, this.variant);
      this.offsets.push(offset);
      this.sizes.push(size);
    }
  }
}
