import { ResizeHandle } from '@hamsterbase-modules/ui';
import type { ReactNode } from 'react';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { useElementWidth } from '@/library/view/shared/hooks/useElementWidth';
import { useSidebarLayout } from '@/library/view/shared/hooks/useSidebarLayout';
import { libraryStyles } from '@/library/view/shared/styles/libraryStyles';
import { ILayoutService } from '@hamsterbase/workbench';

const DEFAULT_LIST_WIDTH = 260;
const MIN_LIST_WIDTH = 220;

export function LibrarySplitLayout({
  testId,
  listId,
  listPart,
  resizeLabel,
  minContentWidth,
  renderList,
  children,
}: {
  readonly testId: string;
  readonly listId: string;
  readonly listPart: string;
  readonly resizeLabel: string;
  readonly minContentWidth?: number;
  readonly renderList: (width: number) => ReactNode;
  readonly children: ReactNode;
}) {
  const layout = useService(ILayoutService);
  const { expanded } = useSidebarLayout();
  useWatchEvent(layout.onDidChangePart, ({ id }) => id === listPart);
  const [availableWidth, observeBody] = useElementWidth();
  const hidden =
    expanded ||
    (minContentWidth !== undefined &&
      availableWidth !== undefined &&
      availableWidth < MIN_LIST_WIDTH + minContentWidth);
  const maxWidth = availableWidth
    ? Math.max(MIN_LIST_WIDTH, Math.min(400, availableWidth - (minContentWidth ?? 360)))
    : 400;
  const width = Math.min(layout.getPart(listPart).size ?? DEFAULT_LIST_WIDTH, maxWidth);

  return (
    <main className={libraryStyles.Root} data-testid={testId}>
      <div ref={observeBody} className={libraryStyles.Body}>
        <section
          id={listId}
          data-testid={listId}
          aria-hidden={hidden}
          inert={hidden}
          style={{ width: hidden ? 0 : width, borderRightWidth: hidden ? 0 : undefined }}
          className={libraryStyles.ListPanel}
        >
          <div className={libraryStyles.ListClip}>{renderList(width - 1)}</div>
          {hidden ? null : (
            <ResizeHandle
              label={resizeLabel}
              controls={listId}
              value={width}
              min={MIN_LIST_WIDTH}
              max={maxWidth}
              defaultValue={DEFAULT_LIST_WIDTH}
              onChange={(next) => layout.setSize(listPart, next)}
            />
          )}
        </section>
        {children}
      </div>
    </main>
  );
}
