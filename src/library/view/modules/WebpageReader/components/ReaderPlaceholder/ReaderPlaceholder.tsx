import { Divider, EmptyState } from '@hamsterbase-modules/ui';
import type { ReactNode } from 'react';
import { cx } from '@/base/styles/cx';
import { libraryStyles } from '@/library/view/shared/styles/libraryStyles';
import { readerStyles } from '@/library/view/shared/styles/readerStyles';
import type { DesktopTestId } from '@/library/view/shared/desktopTestIds';

export function ReaderPlaceholder({
  icon,
  title,
  description,
  testId,
  showHeader,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  testId: DesktopTestId;
  showHeader: boolean;
}) {
  return (
    <section className={cx(libraryStyles.Panel, readerStyles.Root)}>
      {showHeader ? (
        <div aria-hidden className={readerStyles.Header}>
          <Divider edge="bottom" />
        </div>
      ) : null}
      <div className={readerStyles.Placeholder} data-testid={testId}>
        <EmptyState media={icon} title={title} description={description} />
      </div>
    </section>
  );
}
