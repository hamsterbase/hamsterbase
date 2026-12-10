import { getCurrentLocale } from '@/base/locales/common/locale';
import {
  layoutNextLineRange,
  prepareWithSegments,
  setLocale as setPretextLocale,
  type PreparedTextWithSegments,
} from '@chenglou/pretext';
import type { DesktopWebpageRowProps } from '@/library/view/modules/WebpageList/components/DesktopWebpageRow/DesktopWebpageRow';

const TITLE_FONT_SIZE = '500 13px';
const TITLE_LINE_HEIGHT = 20;
const TITLE_MAX_HEIGHT = TITLE_LINE_HEIGHT * 2;
// 与 List.Item / ItemRow 一致：上下内边距 20 + 元信息 16 + 间距 6 + 行间距 4。
const ROW_HEIGHT_WITHOUT_TITLE = 46;
// 与 List.UnopenedDot 一致：5px 圆点 + 6px 右间距，仅占用首行可用宽度。
const UNOPENED_DOT_INLINE_WIDTH = 11;
const LINE_START = { segmentIndex: 0, graphemeIndex: 0 } as const;

/** 虚拟列表的行高测量：标题字号、字重、行高与内边距必须与 List 样式一致。 */
export class WebpageRowMetrics {
  /** 标题左右内边距之和。 */
  static readonly titleHorizontalInset = 40;
  private static localeApplied = false;
  private static titleFont: string | undefined;
  private readonly preparedTitles = new Map<string, PreparedTextWithSegments>();

  constructor() {
    if (!WebpageRowMetrics.localeApplied) {
      setPretextLocale(getCurrentLocale());
      WebpageRowMetrics.localeApplied = true;
    }
  }

  prepareTitle(title: string): PreparedTextWithSegments {
    const cached = this.preparedTitles.get(title);
    if (cached) return cached;
    const prepared = prepareWithSegments(title, WebpageRowMetrics.resolveTitleFont());
    this.preparedTitles.set(title, prepared);
    return prepared;
  }

  /** 标题字体取自全局样式的界面字体，保证测量与渲染一致；样式未就绪时不缓存。 */
  private static resolveTitleFont(): string {
    if (WebpageRowMetrics.titleFont) return WebpageRowMetrics.titleFont;
    const family = getComputedStyle(document.documentElement)
      .getPropertyValue('--hb-font-ui')
      .trim();
    if (!family) return `${TITLE_FONT_SIZE} sans-serif`;
    WebpageRowMetrics.titleFont = `${TITLE_FONT_SIZE} ${family}`;
    return WebpageRowMetrics.titleFont;
  }

  static readonly rowKey = (index: number, props: DesktopWebpageRowProps) =>
    props.webpages[index]?.id ?? index;

  static readonly rowHeight = (index: number, props: DesktopWebpageRowProps): number => {
    const webpage = props.webpages[index];
    if (!webpage || props.titleWidth <= 0) {
      return Math.ceil(ROW_HEIGHT_WITHOUT_TITLE + TITLE_MAX_HEIGHT);
    }
    const preparedTitle = props.metrics.prepareTitle(webpage.title);
    const firstLineWidth = webpage.isOpened
      ? props.titleWidth
      : Math.max(1, props.titleWidth - UNOPENED_DOT_INLINE_WIDTH);
    const firstLine = layoutNextLineRange(preparedTitle, LINE_START, firstLineWidth);
    const hasSecondLine =
      firstLine !== null &&
      layoutNextLineRange(preparedTitle, firstLine.end, props.titleWidth) !== null;
    const titleHeight = hasSecondLine ? TITLE_MAX_HEIGHT : TITLE_LINE_HEIGHT;
    return Math.ceil(ROW_HEIGHT_WITHOUT_TITLE + titleHeight);
  };
}
