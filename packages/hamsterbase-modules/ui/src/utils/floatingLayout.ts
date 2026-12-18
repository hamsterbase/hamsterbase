export type FloatingSide = 'top' | 'right' | 'bottom' | 'left';
export type FloatingAlign = 'start' | 'center' | 'end';

export interface FloatingLayoutInput {
  readonly trigger: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'width' | 'height'>;
  /** 浮层可见盒尺寸（不含外边距）。 */
  readonly panel: { readonly width: number; readonly height: number };
  /** 浮层与触发器之间的间距（px）。 */
  readonly offset: number;
  /** 浮层与视口边缘的最小留白（px）。 */
  readonly gutter: number;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly side: FloatingSide;
  readonly align: FloatingAlign;
  readonly rtl: boolean;
}

export interface FloatingLayout {
  /** 实际显示的方向。 */
  readonly side: FloatingSide;
  /** 浮层可见盒左上角坐标（px）。 */
  readonly top: number;
  readonly left: number;
}

const OPPOSITE: Record<FloatingSide, FloatingSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

function clamp(value: number, min: number, max: number) {
  return Math.round(max < min ? min : Math.max(min, Math.min(value, max)));
}

/** 优先使用 side 和 align；主方向放不下且反方向更宽裕时翻转，最后将位置约束在视口留白内。 */
export function computeFloatingLayout({
  trigger,
  panel,
  offset,
  gutter,
  viewport,
  side,
  align,
  rtl,
}: FloatingLayoutInput): FloatingLayout {
  const space = {
    top: trigger.top - gutter,
    bottom: viewport.height - trigger.bottom - gutter,
    left: trigger.left - gutter,
    right: viewport.width - trigger.right - gutter,
  };
  const vertical = side === 'top' || side === 'bottom';
  const needed = (vertical ? panel.height : panel.width) + offset;
  const opposite = OPPOSITE[side];
  const placed = space[side] < needed && space[opposite] > space[side] ? opposite : side;

  const main =
    placed === 'top'
      ? trigger.top - offset - panel.height
      : placed === 'bottom'
        ? trigger.bottom + offset
        : placed === 'left'
          ? trigger.left - offset - panel.width
          : trigger.right + offset;

  const start = vertical ? trigger.left : trigger.top;
  const length = vertical ? trigger.width : trigger.height;
  const size = vertical ? panel.width : panel.height;
  const edge = vertical && rtl && align !== 'center' ? (align === 'start' ? 'end' : 'start') : align;
  const cross =
    edge === 'start'
      ? start
      : edge === 'end'
        ? start + length - size
        : start + (length - size) / 2;

  return {
    side: placed,
    top: clamp(vertical ? main : cross, gutter, viewport.height - panel.height - gutter),
    left: clamp(vertical ? cross : main, gutter, viewport.width - panel.width - gutter),
  };
}
