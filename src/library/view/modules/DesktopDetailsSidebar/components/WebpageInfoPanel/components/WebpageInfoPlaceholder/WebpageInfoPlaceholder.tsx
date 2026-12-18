import { EmptyState } from '@hamsterbase-modules/ui';
import type { ReactNode } from 'react';
import { webpageInfoStyles } from '@/library/view/modules/DesktopDetailsSidebar/styles/webpageInfoStyles';
import type { DesktopTestId } from '@/library/view/shared/desktopTestIds';

export function WebpageInfoPlaceholder({
  icon,
  text,
  testId,
}: {
  icon: ReactNode;
  text: string;
  testId: DesktopTestId;
}) {
  return (
    <div className={webpageInfoStyles.Placeholder} data-testid={testId}>
      <EmptyState size="sm" media={icon} description={text} />
    </div>
  );
}
