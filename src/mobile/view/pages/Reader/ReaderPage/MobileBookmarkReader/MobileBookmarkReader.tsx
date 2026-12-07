import { Camera, ExternalLink } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { BookmarkCard } from '@/base/react/webpage-import/BookmarkCard/BookmarkCard';
import { useBookmarkCapture } from '@/base/react/webpage-import/BookmarkCard/useBookmarkCapture';
import type { CatalogEntry } from '@/core/documentModels';
import { webpageDomain } from '@/core/filter/webpageRules';
import { snapshotFormat } from '@/core/snapshotFileName';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { IWebpageService } from '@/services/webpage/common/webpageService';

/** 手机书签阅读页：主按钮原地补抓离线快照，次按钮在系统浏览器打开原链接。 */
export function MobileBookmarkReader({ webpage }: { webpage: CatalogEntry }) {
  const analytics = useService(IAnalyticsService);
  const host = useService(IWebImportHost);
  const pages = useService(IWebpageService);
  const reader = useService(IMobileReaderService);
  const browsing = useService(IMobileBrowsingService);
  const toast = useService(IMobileToastService);
  const native = host.native;
  const capture = useBookmarkCapture(
    native
      ? async () => {
          const result = await native.capture(webpage.url);
          if (!result) return;
          await pages.upgradeBookmarkSnapshot(webpage.id, result.file);
          analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
            source: 'bookmark_upgrade',
            format: snapshotFormat(result.file.name),
            count_bucket: '1',
          });
          reader.setPreferredMode('reader');
          toast.show({ message: localize('import.snapshotSaved'), variant: 'success' });
        }
      : undefined,
  );
  return (
    <BookmarkCard
      page={webpage}
      note={localize(capture.available ? 'import.offlineHint' : 'import.webHint')}
      error={capture.error}
      actions={
        <>
          {capture.available && (
            <button
              type="button"
              className="m-button is-primary is-full"
              disabled={capture.busy}
              onClick={() => void capture.run()}
            >
              <Camera aria-hidden size={17} strokeWidth={1.75} />
              {localize(capture.busy ? 'upload.saving' : 'import.saveSnapshot')}
            </button>
          )}
          <button
            type="button"
            className={capture.available ? 'm-button is-full' : 'm-button is-primary is-full'}
            disabled={!webpageDomain(webpage.url)}
            onClick={() => browsing.openOriginal(webpage.url)}
          >
            <ExternalLink aria-hidden size={17} strokeWidth={1.75} />
            {localize('import.openBrowser')}
          </button>
        </>
      }
    />
  );
}
