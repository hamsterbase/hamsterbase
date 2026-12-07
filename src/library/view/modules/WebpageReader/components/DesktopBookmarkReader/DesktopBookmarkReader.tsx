import { Button } from '@hamsterbase/ui';
import { Camera, ExternalLink } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { BookmarkCard } from '@/base/react/webpage-import/BookmarkCard/BookmarkCard';
import { useBookmarkCapture } from '@/base/react/webpage-import/BookmarkCard/useBookmarkCapture';
import type { CatalogEntry } from '@/core/documentModels';
import { webpageDomain } from '@/core/filter/webpageRules';
import { snapshotFormat } from '@/core/snapshotFileName';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import { useDesktopToast } from '@/library/view/overlays/DesktopToast/useDesktopToast';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { IWebpageService } from '@/services/webpage/common/webpageService';

/** 桌面与 iPad 的书签阅读页：iPad 可原地用原生 WebView 补抓离线快照，桌面只提供打开原链接。 */
export function DesktopBookmarkReader({ webpage }: { webpage: CatalogEntry }) {
  const analytics = useService(IAnalyticsService);
  const host = useService(IWebImportHost);
  const pages = useService(IWebpageService);
  const interaction = useService(IWebpageInteractionService);
  const toast = useDesktopToast();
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
          interaction.setPreferredReaderMode('reader');
          toast({ message: localize('import.snapshotSaved'), variant: 'success' });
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
            <Button
              size="lg"
              loading={capture.busy}
              icon={<Camera aria-hidden size={14} strokeWidth={1.75} />}
              onClick={() => void capture.run()}
            >
              {localize(capture.busy ? 'upload.saving' : 'import.saveSnapshot')}
            </Button>
          )}
          <Button
            size="lg"
            variant="secondary"
            disabled={!webpageDomain(webpage.url)}
            icon={<ExternalLink aria-hidden size={14} strokeWidth={1.75} />}
            onClick={() => interaction.openOriginal(webpage.url)}
          >
            {localize('import.openBrowser')}
          </Button>
        </>
      }
    />
  );
}
