/** 跨端与跨模式共用的文本上下文阅读锚点。 */
export interface ReadingAnchor {
  readonly text: string;
  readonly before: string;
  readonly after: string;
  /** 同模式兜底比例（0..1）；跨模式恢复时不使用此比例。 */
  readonly ratio: number;
}

export interface ReadingScrollMetrics {
  readonly scrollTop: number;
  readonly viewportHeight: number;
  readonly scrollHeight: number;
  readonly maxScroll: number;
  readonly ratio: number;
  /** 不足约 1.5 屏的短文不记录跨端书签，也不在冷打开时自动跳转。 */
  readonly isShort: boolean;
}

export interface CapturedReadingLocation {
  readonly anchor: ReadingAnchor;
  readonly isShort: boolean;
  readonly scrollTop: number;
}

/** 正文有另一种呈现时，书签使用原文，几何位置使用可见块。 */
export interface ReadingPositionAdapter {
  /** 命中替代块时返回其对应的原文块。 */
  sourceOf(hit: Element): Element | undefined;
  /** 原文收起时返回当前显示的替代块。 */
  displayedOf(source: Element): Element | undefined;
}

export interface RestoreReadingLocationOptions {
  readonly adapter?: ReadingPositionAdapter;
  readonly topOffset?: number;
  readonly allowRatioFallback?: boolean;
  /** 同模式文字丢失时，在指定面板内按比例恢复。省略时使用根文档。 */
  readonly fallbackScroller?: Element;
  readonly skipIfShort?: boolean;
}

export interface RestoreReadingLocationResult {
  readonly matched: 'text' | 'ratio' | 'none';
  readonly scroller?: Element;
}
