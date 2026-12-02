import { Divider } from '../Divider/Divider';
import { useRef, useState, type ComponentPropsWithRef, type PointerEvent } from 'react';
import { clsx } from 'clsx/lite';
import { resizeHandleStyles as styles } from './styles';

export type ResizeHandleEdge = keyof typeof styles.edges;

export interface ResizeHandleProps extends Omit<ComponentPropsWithRef<'div'>,
  'children' | 'onChange' | 'defaultValue' | 'onDoubleClick' | 'onKeyDown' |
  'onPointerEnter' | 'onPointerDown' | 'onPointerMove' | 'onPointerUp' |
  'onLostPointerCapture' | 'onPointerCancel'> {
  readonly label: string;
  readonly controls: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly defaultValue?: number;
  readonly step?: number;
  readonly showDivider?: boolean;
  readonly inset?: number;
  readonly edge?: ResizeHandleEdge;
  readonly onChange: (value: number) => void;
}

export function ResizeHandle({
  label, controls, value, min, max, defaultValue, step = 16, showDivider = true,
  inset = 0, edge = 'right', onChange, className, style, ...props
}: ResizeHandleProps) {
  const sign = edge === 'right' ? 1 : -1;
  const drag = useRef<{ pointerId: number; x: number; width: number } | undefined>(undefined);
  const feedback = useRef<HTMLSpanElement>(null);
  const trackPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (feedback.current) {
      feedback.current.style.transform = `translateY(${event.clientY - rect.top - rect.height / 2}px)`;
    }
  };
  const [dragging, setDragging] = useState(false);
  const resize = (width: number) => onChange(Math.max(min, Math.min(max, width)));

  return (
    <div
      {...props}
      role="separator"
      aria-label={label}
      aria-controls={controls}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      className={clsx(styles.Root, styles.edges[edge], className)}
      style={{ insetBlock: inset, ...style }}
      data-resize-handle
      data-dragging={dragging}
      onDoubleClick={() => { if (defaultValue !== undefined) resize(defaultValue); }}
      onKeyDown={(event) => {
        // 方向键移动的是边界本身：左边界向右移动时宽度减小。
        const width = {
          Home: min,
          End: max,
          ArrowLeft: value - step * sign,
          ArrowRight: value + step * sign,
        }[event.key];
        if (width === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        resize(width);
      }}
      onPointerEnter={trackPointer}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary || drag.current) return;
        event.preventDefault();
        trackPointer(event);
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointerId: event.pointerId, x: event.clientX, width: value };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        trackPointer(event);
        const current = drag.current;
        if (current?.pointerId !== event.pointerId) return;
        resize(current.width + (event.clientX - current.x) * sign);
      }}
      onPointerUp={(event) => {
        if (drag.current?.pointerId !== event.pointerId) return;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        drag.current = undefined;
        setDragging(false);
      }}
      onLostPointerCapture={() => {
        drag.current = undefined;
        setDragging(false);
      }}
      onPointerCancel={() => {
        drag.current = undefined;
        setDragging(false);
      }}
    >
      {showDivider && <Divider orientation="vertical" className={styles.Line} />}
      <span aria-hidden className={styles.Feedback}>
        <span ref={feedback} className={styles.Gradient} />
      </span>
      {dragging ? <div aria-hidden className={styles.DragShield} /> : null}
    </div>
  );
}
