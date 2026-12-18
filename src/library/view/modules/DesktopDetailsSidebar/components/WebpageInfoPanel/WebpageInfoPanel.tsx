import type { CatalogEntry } from '@hamsterbase/domain';
import { Spinner } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import type { WebpageResourcePhase } from '@/services/webpage/common/webpageService';
import { CircleAlert } from 'lucide-react';
import { webpageInfoStyles } from '@/library/view/modules/DesktopDetailsSidebar/styles/webpageInfoStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';

import { WebpageFields } from '@/library/view/modules/DesktopDetailsSidebar/components/WebpageInfoPanel/components/WebpageFields/WebpageFields';
import { EmptyWebpageInfo } from '@/library/view/modules/DesktopDetailsSidebar/components/WebpageInfoPanel/components/EmptyWebpageInfo/EmptyWebpageInfo';
import { WebpageInfoPlaceholder } from '@/library/view/modules/DesktopDetailsSidebar/components/WebpageInfoPanel/components/WebpageInfoPlaceholder/WebpageInfoPlaceholder';

export function WebpageInfoPanel({
  webpage,
  selected,
  phase,
  error,
}: {
  webpage?: CatalogEntry;
  selected: boolean;
  phase: WebpageResourcePhase;
  error?: string;
}) {
  return (
    <section className={webpageInfoStyles.Root} data-testid={desktopTestIds.webpageInfo}>
      {phase === 'loading' ? (
        <WebpageInfoPlaceholder
          icon={<Spinner className="size-[26px]" strokeWidth={1.3} />}
          testId={desktopTestIds.webpageInfoLoading}
          text={localize('library.loadingWebpageInfo')}
        />
      ) : phase === 'error' ? (
        <WebpageInfoPlaceholder
          icon={<CircleAlert size={26} strokeWidth={1.3} />}
          testId={desktopTestIds.webpageInfoError}
          text={error ?? localize('library.webpageInfoLoadFailed')}
        />
      ) : webpage && phase === 'ready' ? (
        <WebpageFields key={webpage.id} webpage={webpage} />
      ) : (
        <EmptyWebpageInfo selected={selected} />
      )}
    </section>
  );
}
