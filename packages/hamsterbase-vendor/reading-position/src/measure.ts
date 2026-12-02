import { isRootElement } from './dom';
import type { ReadingScrollMetrics } from './types';

/** 测量窗口或指定内层滚动容器的滚动进度与短文标记。 */
export function measureReadingScroll(window: Window, scroller?: Element): ReadingScrollMetrics {
  const doc = window.document;
  const root = doc.scrollingElement ?? doc.documentElement ?? doc.body;
  const isInner = Boolean(scroller && !isRootElement(window, scroller));
  const viewportHeight = isInner
    ? Math.max(1, scroller!.clientHeight)
    : Math.max(1, window.innerHeight || root?.clientHeight || 1);
  const scrollHeight = isInner
    ? Math.max(viewportHeight, scroller!.scrollHeight)
    : Math.max(viewportHeight, root?.scrollHeight ?? viewportHeight);
  const scrollTop = isInner
    ? Math.max(0, scroller!.scrollTop)
    : Math.max(0, window.scrollY, root?.scrollTop ?? 0);
  const maxScroll = Math.max(0, scrollHeight - viewportHeight);
  const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;
  const isShort = scrollHeight < viewportHeight * 1.5;
  return { scrollTop, viewportHeight, scrollHeight, maxScroll, ratio, isShort };
}
