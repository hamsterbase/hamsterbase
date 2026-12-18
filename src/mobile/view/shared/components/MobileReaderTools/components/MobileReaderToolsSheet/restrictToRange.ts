import { configurator, Modifier, type DragOperation } from '@dnd-kit/abstract';

export interface DragRange {
  readonly top: number;
  readonly bottom: number;
}

/** 把拖动限制在拖动开始时算出的纵向区间内，区间为空时不限制。 */
export class RestrictToRange extends Modifier {
  static configure = configurator(RestrictToRange);

  declare options?: { readonly range: () => DragRange | undefined };

  override apply({ shape, transform }: DragOperation) {
    const range = this.options?.range();
    if (!shape || !range) return transform;
    const { top, bottom } = shape.initial.boundingRectangle;
    const y = Math.min(Math.max(transform.y, range.top - top), range.bottom - bottom);
    return { ...transform, y };
  }
}
