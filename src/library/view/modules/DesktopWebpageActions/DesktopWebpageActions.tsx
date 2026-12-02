import { BookmarkBadge } from '@/base/react/webpage-import/BookmarkBadge/BookmarkBadge';
import type { ReactNode } from 'react';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebpageBrowsingService } from '@/library/services/webpage-browsing/webpageBrowsingService';
import { ReaderModeToggle } from '@/library/view/modules/DesktopWebpageActions/components/ReaderModeToggle/ReaderModeToggle';
import { WebpageActionButtons } from '@/library/view/modules/DesktopWebpageActions/components/WebpageActionButtons/WebpageActionButtons';
import { contentStyles } from '@/library/view/shared/styles/contentStyles';
import { useService } from '@/base/react/useService';

/** 阅读区顶栏中部模式切换与右侧网页操作组；通过分隔线与最右侧布局开关隔离。 */
export function DesktopWebpageActions({ trailing }: { readonly trailing?: ReactNode }) {
  const browsing = useService(IWebpageBrowsingService);
  useWatchEvent(browsing.onDidChange);
  const { selected, selectedDeleted } = browsing.state;
  return (
    <>
      <div className={contentStyles.CenterControl}>
        {selected?.fileType === 'url' ? <BookmarkBadge /> : selected ? <ReaderModeToggle /> : null}
      </div>
      <div className={contentStyles.Actions}>
        {selected ? (
          <>
            <WebpageActionButtons key={selected.id} webpage={selected} deleted={selectedDeleted} />
            {trailing ? <span aria-hidden className={contentStyles.ActionDivider} /> : null}
          </>
        ) : null}
        {trailing}
      </div>
    </>
  );
}
