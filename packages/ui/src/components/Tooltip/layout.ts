import {
  computeFloatingLayout,
  type FloatingAlign,
  type FloatingSide,
} from '../../utils/floatingLayout';

export type TooltipSide = FloatingSide;
export type TooltipAlign = FloatingAlign;

export interface TooltipLayoutInput {
  readonly trigger: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'width' | 'height'>;
  /** 浮层可见部分的尺寸（不含外边距）。 */
  readonly panel: { readonly width: number; readonly height: number };
  /** 浮层的外边距：既是与触发器的间距，也是与视口边缘的最小间距。 */
  readonly margin: number;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly side: TooltipSide;
  readonly align: TooltipAlign;
  readonly rtl: boolean;
}

export interface TooltipLayout {
  /** 实际显示的方向。 */
  readonly side: TooltipSide;
  /** 浮层外边距盒左上角的位置，直接写入 fixed 定位的 top 和 left。 */
  readonly top: number;
  readonly left: number;
}

/** 优先使用 side 和 align；主方向放不下且反方向更宽裕时翻转，最后把位置约束在视口内。 */
export function computeTooltipLayout({
  trigger,
  panel,
  margin,
  viewport,
  side,
  align,
  rtl,
}: TooltipLayoutInput): TooltipLayout {
  const layout = computeFloatingLayout({
    trigger,
    panel,
    offset: margin,
    gutter: margin,
    viewport,
    side,
    align,
    rtl,
  });
  return {
    side: layout.side,
    top: layout.top - margin,
    left: layout.left - margin,
  };
}
