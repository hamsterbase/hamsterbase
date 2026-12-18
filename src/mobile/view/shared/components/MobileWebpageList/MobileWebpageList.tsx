import { useCallback, useMemo, useRef, useState } from 'react';
import { useService } from '@/base/react/useService';
import type { WebpageSearchHit } from '@/services/webpage/common/webpageService';
import type { MobileReaderLocationState } from '@/mobile/services/routes/mobileRoutes';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { MobileWebpageRow } from '@/mobile/view/shared/components/MobileWebpageRow/MobileWebpageRow';
import {
  MobileWebpageListBounds,
  sharedMobileWebpageRowMetrics,
  type MobileWebpageListVariant,
} from './mobileWebpageRowMetrics';

const OVERSCAN_COUNT = 4;

let lastKnownListWidth = 0;

function readInitialListWidth(): number {
  if (lastKnownListWidth > 0) return lastKnownListWidth;
  if (typeof document !== 'undefined' && document.documentElement.clientWidth > 0) {
    return document.documentElement.clientWidth;
  }
  return typeof window !== 'undefined' ? window.innerWidth : 0;
}

interface ViewportState {
  readonly width: number;
  readonly viewportHeight: number;
  readonly listOffsetTop: number;
  readonly scrollTop: number;
}

export interface MobileWebpageListProps {
  readonly items: readonly WebpageSearchHit[];
  readonly dateFormatter: Intl.DateTimeFormat;
  readonly readerState?: MobileReaderLocationState;
  readonly highlightTerms?: readonly string[];
  readonly variant?: MobileWebpageListVariant;
  readonly testId?: string;
  readonly className?: string;
  readonly onOpen?: () => void;
}

/** 移动端网页虚拟列表：复用页面滚动容器 .m-page，通过 pretext 测量行高并只渲染可见区及预渲染行。 */
export function MobileWebpageList({
  items,
  dateFormatter,
  readerState,
  highlightTerms,
  variant = 'default',
  testId = 'mobile-webpage-list',
  className,
  onOpen,
}: MobileWebpageListProps) {
  const scrollRestorationService = useService(IMobileScrollRestorationService);
  const [viewport, setViewport] = useState<ViewportState>(() => ({
    width: readInitialListWidth(),
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 0,
    listOffsetTop: 0,
    scrollTop: scrollRestorationService.getSavedScrollTop(),
  }));

  const bounds = useMemo(
    () =>
      new MobileWebpageListBounds(sharedMobileWebpageRowMetrics, items, viewport.width, variant),
    [items, variant, viewport.width],
  );

  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  const bindList = useCallback((element: HTMLUListElement | null) => {
    if (!element) return;
    const scrollContainer = element.closest('.m-page') as HTMLElement | null;
    if (!scrollContainer) return;

    const syncGeometryAndScroll = () => {
      const width = element.clientWidth;
      if (width > 0) lastKnownListWidth = width;
      const viewportHeight = scrollContainer.clientHeight;
      const listOffsetTop = Math.max(
        0,
        element.getBoundingClientRect().top -
          scrollContainer.getBoundingClientRect().top +
          scrollContainer.scrollTop,
      );
      const scrollTop = scrollContainer.scrollTop;
      setViewport((prev) => {
        const geometryChanged =
          prev.width !== width ||
          prev.viewportHeight !== viewportHeight ||
          Math.abs(prev.listOffsetTop - listOffsetTop) >= 0.5;
        if (!geometryChanged) {
          if (prev.scrollTop === scrollTop) return prev;
          if (scrollTop !== 0) {
            const currentBounds = boundsRef.current;
            const prevRange = currentBounds.getVisibleRange(
              prev.scrollTop,
              prev.listOffsetTop,
              prev.viewportHeight,
              OVERSCAN_COUNT,
            );
            const nextRange = currentBounds.getVisibleRange(
              scrollTop,
              prev.listOffsetTop,
              prev.viewportHeight,
              OVERSCAN_COUNT,
            );
            if (
              prevRange.startIndex === nextRange.startIndex &&
              prevRange.stopIndex === nextRange.stopIndex
            ) {
              return prev;
            }
          }
        }
        return { width, viewportHeight, listOffsetTop, scrollTop };
      });
    };

    const handleScroll = () => {
      const nextScrollTop = scrollContainer.scrollTop;
      setViewport((prev) => {
        if (prev.scrollTop === nextScrollTop) return prev;
        if (nextScrollTop !== 0) {
          const currentBounds = boundsRef.current;
          const prevRange = currentBounds.getVisibleRange(
            prev.scrollTop,
            prev.listOffsetTop,
            prev.viewportHeight,
            OVERSCAN_COUNT,
          );
          const nextRange = currentBounds.getVisibleRange(
            nextScrollTop,
            prev.listOffsetTop,
            prev.viewportHeight,
            OVERSCAN_COUNT,
          );
          if (
            prevRange.startIndex === nextRange.startIndex &&
            prevRange.stopIndex === nextRange.stopIndex
          ) {
            return prev;
          }
        }
        return { ...prev, scrollTop: nextScrollTop };
      });
    };

    syncGeometryAndScroll();

    // 父容器 .m-page 的 ref 回调在其之后恢复 scrollTop，微任务里同步一次确保可见区间与恢复位置一致。
    let active = true;
    queueMicrotask(() => {
      if (active) syncGeometryAndScroll();
    });

    const observer = new ResizeObserver(syncGeometryAndScroll);
    observer.observe(element);
    observer.observe(scrollContainer);
    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      active = false;
      observer.disconnect();
      scrollContainer.removeEventListener('scroll', handleScroll);
    };
  }, []);

  const range = bounds.getVisibleRange(
    viewport.scrollTop,
    viewport.listOffsetTop,
    viewport.viewportHeight,
    OVERSCAN_COUNT,
  );
  const totalHeight = bounds.getEstimatedTotalHeight();

  const rows = [];
  for (let index = range.startIndex; index <= range.stopIndex; index += 1) {
    const webpage = items[index]!;
    const { offset, size } = bounds.getRowBounds(index);
    rows.push(
      <MobileWebpageRow
        key={webpage.id}
        webpage={webpage}
        snippet={webpage.snippet}
        dateFormatter={dateFormatter}
        readerState={readerState}
        highlightTerms={highlightTerms}
        onOpen={onOpen}
        index={index}
        totalCount={items.length}
        style={{
          top: offset,
          height: size,
        }}
      />,
    );
  }

  return (
    <ul
      ref={bindList}
      className={className ? `m-list m-article-list ${className}` : 'm-list m-article-list'}
      data-testid={testId}
      style={{ height: totalHeight }}
    >
      {rows}
    </ul>
  );
}
