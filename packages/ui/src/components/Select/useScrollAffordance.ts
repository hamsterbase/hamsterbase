import { useEffect, useRef, useState, type RefObject } from 'react';

export type ScrollSide = 'top' | 'bottom';

const atStart = (node: HTMLElement) => node.scrollTop <= 1;
const atEnd = (node: HTMLElement) => node.scrollTop + node.clientHeight >= node.scrollHeight - 1;

/** 列表两端的滚动提示：是否还有被裁剪的内容，以及悬停提示时的连续滚动。 */
export function useScrollAffordance(list: RefObject<HTMLElement | null>) {
  const [edges, setEdges] = useState({ top: false, bottom: false });
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  // Only re-render when an edge actually flips; scroll events fire every frame.
  const update = () => {
    const node = list.current;
    if (!node) return;
    const top = !atStart(node);
    const bottom = !atEnd(node);
    setEdges(previous => previous.top === top && previous.bottom === bottom ? previous : { top, bottom });
  };
  const stop = () => {
    clearInterval(timer.current);
    timer.current = undefined;
  };
  // Keep one timer while hovering an affordance; stop on exit, close, unmount or at the edge.
  // Reaching the edge removes the affordance without a pointerleave, so the timer stops itself.
  const start = (side: ScrollSide) => {
    stop();
    const direction = side === 'top' ? -1 : 1;
    timer.current = setInterval(() => {
      const node = list.current;
      if (!node) { stop(); return; }
      node.scrollBy({ top: direction * 4 });
      if (direction < 0 ? node.scrollTop <= 0 : atEnd(node)) stop();
    }, 16);
  };

  useEffect(() => stop, []);

  return { edges, update, start, stop };
}
