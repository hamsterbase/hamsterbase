import { EmptyState } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { webpageInfoStyles } from '@/library/view/modules/DesktopDetailsSidebar/styles/webpageInfoStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';

export function EmptyWebpageInfo({ selected }: { selected: boolean }) {
  return (
    <div className={webpageInfoStyles.Placeholder} data-testid={desktopTestIds.webpageInfoEmpty}>
      <EmptyState
        size="sm"
        description={
          selected ? localize('library.webpageInfoLoadFailed') : localize('library.selectPageInfo')
        }
      />
    </div>
  );
}
