import { cssPx } from '../../utils/css';

export type MenuPlacement = 'aligned' | 'below' | 'above';

/** 菜单定位用到的样式 token（px）。 */
export interface MenuMetrics {
  readonly gutter: number;
  readonly maxHeight: number;
  readonly affordance: number;
}

export interface MenuLayoutInput {
  readonly placement?: 'auto' | 'bottom';
  readonly trigger: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'width' | 'height'>;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly metrics: MenuMetrics;
  /** 菜单按内容撑开时的宽度。 */
  readonly panelWidth: number;
  /** 菜单自身边框占用的高度（菜单高度减去列表高度）。 */
  readonly borderHeight: number;
  /** 列表内容总高度（含内边距）。 */
  readonly contentHeight: number;
  /** 初始高亮行在列表内的位置；没有可用选项时为 undefined。 */
  readonly row?: { readonly top: number; readonly height: number; readonly hasNext: boolean };
}

export interface MenuLayout {
  readonly placement: MenuPlacement;
  readonly top: number;
  readonly left: number;
  readonly width: number;
  /** 列表的 max-height。 */
  readonly maxHeight: number;
  readonly scrollTop: number;
}

export function readMenuMetrics(panel: Element): MenuMetrics {
  return {
    gutter: cssPx(panel, '--hub-menu-gutter'),
    maxHeight: cssPx(panel, '--hub-menu-max-height'),
    affordance: cssPx(panel, '--hub-scroll-affordance'),
  };
}

/** 默认让初始行与触发器对齐；bottom 模式固定在触发器下方并按剩余空间限制高度。 */
export function computeMenuLayout({ placement = 'auto', trigger, viewport, metrics, panelWidth, borderHeight, contentHeight, row }: MenuLayoutInput): MenuLayout {
  const { gutter, maxHeight, affordance } = metrics;
  const rowHeight = row?.height ?? trigger.height;
  const rowTop = row?.top ?? 0;
  const width = Math.min(Math.max(trigger.width, panelWidth), viewport.width - gutter * 2);
  const left = Math.max(gutter, Math.min(trigger.left, viewport.width - width - gutter));
  const center = trigger.top + trigger.height / 2;
  const itemCenter = rowTop + rowHeight / 2;
  const idealTop = center - itemCenter;
  const height = Math.min(contentHeight, maxHeight, viewport.height - gutter * 2);

  if (placement === 'bottom') {
    const available = Math.max(0, Math.min(height, viewport.height - trigger.bottom - gutter - borderHeight));
    return { placement: 'below', top: trigger.bottom, left, width, maxHeight: available, scrollTop: Math.max(0, itemCenter - available / 2) };
  }

  // A few clipped rows become scrollable while the selected row stays under the trigger.
  // Near the viewport edge there is no room for the selected row plus a scroll affordance:
  // use a conventional below/above popup instead.
  const canAlign = center - gutter >= affordance + rowHeight / 2
    && viewport.height - gutter - center >= affordance + rowHeight / 2;
  if (canAlign) {
    let top = Math.max(gutter, idealTop);
    // Clipping the top also reduces the list height; otherwise there is no scroll range
    // when a short list fits the screen but not the selected-row alignment.
    const clipped = Math.min(height, contentHeight - Math.max(0, top - idealTop));
    const available = Math.min(clipped, viewport.height - gutter - top);
    // Keep the row visible above what sits under it once settled: the bottom scroll affordance when
    // rows follow, otherwise only the list padding. Reserving an affordance for the last row would push
    // it below the trigger, so a second click at the same point would hit the previous option.
    const reserve = row?.hasNext ? affordance : contentHeight - (rowTop + rowHeight);
    if (center - top > available - reserve - rowHeight / 2) top = center - available + reserve + rowHeight / 2;
    return { placement: 'aligned', top, left, width, maxHeight: Math.max(rowHeight, available), scrollTop: Math.max(0, itemCenter - (center - top)) };
  }

  const below = viewport.height - trigger.bottom - gutter;
  const above = trigger.top - gutter;
  const down = below >= height || below >= above;
  const available = Math.min(height, down ? below : above);
  const listHeight = Math.max(rowHeight, available);
  // Opening upward anchors the menu's real bottom edge (list plus border) to the trigger's top.
  const top = down ? trigger.bottom : trigger.top - Math.min(contentHeight, listHeight) - borderHeight;
  return { placement: down ? 'below' : 'above', top, left, width, maxHeight: listHeight, scrollTop: Math.max(0, itemCenter - available / 2) };
}
