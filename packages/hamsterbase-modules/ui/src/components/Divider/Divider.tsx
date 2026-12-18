import type { ComponentPropsWithRef, CSSProperties } from 'react';
import { clsx } from 'clsx/lite';
import { dividerStyles as styles } from './styles';

export type DividerOrientation = keyof typeof styles.orientations;
export type DividerTone = keyof typeof styles.tones;
export type DividerEdge = 'top' | 'bottom' | 'left' | 'right';

export interface DividerProps extends Omit<ComponentPropsWithRef<'span'>, 'children'> {
  readonly orientation?: DividerOrientation;
  readonly tone?: DividerTone;
  readonly edge?: DividerEdge;
  readonly inset?: number;
  readonly length?: number;
}

/** 贴边：绝对定位到容器的一条边，inset 为两端内缩。 */
function edgeGeometry(edge: DividerEdge, horizontal: boolean, inset: number, length?: number): CSSProperties {
  return horizontal
    ? { [edge]: 0, left: inset, right: inset, width: length ?? 'auto' }
    : { [edge]: 0, top: inset, bottom: inset, height: length };
}

/** 文档流内：inset 为两端外边距；指定 length 时在交叉轴上居中。 */
function flowGeometry(horizontal: boolean, inset: number, length?: number): CSSProperties {
  const centered: CSSProperties = length === undefined ? {} : { alignSelf: 'center' };
  if (!horizontal) return { marginBlock: inset, height: length, ...centered };
  const fill = inset ? `calc(100% - ${inset * 2}px)` : undefined;
  return { marginInline: inset, width: length ?? fill, ...centered };
}

export function Divider({
  orientation = 'horizontal', tone = 'default', edge, inset = 0, length, className, style, ...props
}: DividerProps) {
  const direction = edge ? (edge === 'left' || edge === 'right' ? 'vertical' : 'horizontal') : orientation;
  const horizontal = direction === 'horizontal';
  const geometry = edge ? edgeGeometry(edge, horizontal, inset, length) : flowGeometry(horizontal, inset, length);

  return (
    <span
      {...props}
      aria-hidden="true"
      data-divider=""
      data-orientation={direction}
      data-tone={tone}
      data-edge={edge}
      className={clsx(styles.Root, styles.orientations[direction], styles.tones[tone], edge && 'absolute', className)}
      style={{ ...geometry, ...style }}
    />
  );
}
