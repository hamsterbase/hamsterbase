import { useCallback, type CSSProperties } from 'react';
import type { TocItem } from '@hamsterbase-modules/ebook';
import './ebookTocList.css';

interface FlatTocItem {
  readonly item: TocItem;
  readonly depth: number;
}

function flatten(items: readonly TocItem[], depth = 0, out: FlatTocItem[] = []): FlatTocItem[] {
  for (const item of items) {
    out.push({ item, depth });
    if (item.children?.length) flatten(item.children, depth + 1, out);
  }
  return out;
}

/** 书籍目录：按层级缩进平铺，当前章节高亮并在打开时滚动到可见位置。 */
export function EbookTocList({
  items,
  currentId,
  pageOf,
  emptyLabel,
  onSelect,
}: {
  readonly items: readonly TocItem[];
  readonly currentId?: string;
  readonly pageOf?: (item: TocItem) => number | undefined;
  readonly emptyLabel: string;
  readonly onSelect: (item: TocItem) => void;
}) {
  const revealCurrent = useCallback(
    (element: HTMLButtonElement | null) => element?.scrollIntoView({ block: 'center' }),
    // 仅在当前章节变化时重新定位，避免其他状态刷新打断手动滚动。
    [currentId],
  );
  if (items.length === 0) return <p className="hb-ebook-panel-empty">{emptyLabel}</p>;
  return (
    <ul className="hb-ebook-toc">
      {flatten(items).map(({ item, depth }) => {
        const current = item.id === currentId;
        const page = pageOf?.(item);
        return (
          <li key={item.id}>
            <button
              type="button"
              className="hb-ebook-toc-item"
              style={{ '--hb-toc-depth': Math.min(depth, 5) } as CSSProperties}
              aria-current={current ? 'true' : undefined}
              ref={current ? revealCurrent : undefined}
              onClick={() => onSelect(item)}
            >
              <span>{item.title}</span>
              {page && <span className="hb-ebook-toc-page">{page}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
