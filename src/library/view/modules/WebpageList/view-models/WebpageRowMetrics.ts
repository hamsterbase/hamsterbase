import { getCurrentLocale } from '@/base/locales/common/locale';
import {
  layout,
  prepare,
  setLocale as setPretextLocale,
  type PreparedText,
} from '@chenglou/pretext';
import type { DesktopWebpageRowProps } from '@/library/view/modules/WebpageList/components/DesktopWebpageRow/DesktopWebpageRow';

const TITLE_FONT_SIZE = '400 13px';
const TITLE_LINE_HEIGHT = 20;
const TITLE_MAX_HEIGHT = TITLE_LINE_HEIGHT * 2;
// 与 List.Item / ItemRow 一致：上下内边距 16 + 元信息 16 + 间距 4 + 行间距 4。
const ROW_HEIGHT_WITHOUT_TITLE = 40;

/** 虚拟列表的行高测量：标题字号、行高与内边距必须与 List 样式一致。 */
export class WebpageRowMetrics {
  /** 标题左右内边距之和。 */
  static readonly titleHorizontalInset = 40;
  private static localeApplied = false;
  private static titleFont: string | undefined;
  private readonly preparedTitles = new Map<string, PreparedText>();

  constructor() {
    if (!WebpageRowMetrics.localeApplied) {
      setPretextLocale(getCurrentLocale());
      WebpageRowMetrics.localeApplied = true;
    }
  }

  prepareTitle(title: string): PreparedText {
    const cached = this.preparedTitles.get(title);
    if (cached) return cached;
    const prepared = prepare(title, WebpageRowMetrics.resolveTitleFont());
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
    props.rows[index]?.webpage.id ?? index;

  static readonly rowHeight = (index: number, props: DesktopWebpageRowProps): number => {
    const row = props.rows[index];
    if (!row || props.titleWidth <= 0) {
      return Math.ceil(ROW_HEIGHT_WITHOUT_TITLE + TITLE_MAX_HEIGHT);
    }
    const measured = layout(row.preparedTitle, props.titleWidth, TITLE_LINE_HEIGHT).height;
    const titleHeight = Math.max(TITLE_LINE_HEIGHT, Math.min(measured, TITLE_MAX_HEIGHT));
    return Math.ceil(ROW_HEIGHT_WITHOUT_TITLE + titleHeight);
  };
}
