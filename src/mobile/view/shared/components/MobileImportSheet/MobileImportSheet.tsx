import { fallbackTitle, snapshotFormat } from '@hamsterbase/domain';
import { Sheet, Switch } from '@hamsterbase-modules/ui-mobile';
import { BookOpen, Camera, ChevronRight, Link2, Upload, Star } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { SnapshotDocument } from '@hamsterbase-modules/snapshot-parser';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { LinkImportFields } from '@/base/react/webpage-import/LinkImportFields/LinkImportFields';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { mobileReaderPath } from '@/mobile/services/routes/mobileRoutes';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import type { WebpageImportDraft } from '@/services/webpage/common/WebpageImportDraft';
import { useMobileEbookImport } from '../../ebook/useMobileEbookImport';
import './mobileImportSheet.css';

export function MobileImportSheet({ draft, close }: { draft: WebpageImportDraft; close(): void }) {
  const books = useMobileEbookImport({ close });
  const analytics = useService(IAnalyticsService);
  const pages = useService(IWebpageService);
  const reader = useService(IMobileReaderService);
  const toast = useService(IMobileToastService);
  const navigate = useNavigate();
  const location = useLocation();
  const picker = useRef<HTMLInputElement>(null);
  const [fileBusy, setFileBusy] = useState(false);
  useWatchEvent(draft.onDidChange);
  useWatchEvent(pages.onDidChange);
  const busy = draft.busy || fileBusy;
  const done = async (capture: boolean) => {
    const result = await draft.submit(capture);
    if (!result) return;
    close();
    if (result.kind === 'snapshot') reader.setPreferredMode('reader');
    const open = () => {
      void navigate(mobileReaderPath(result.id), {
        state: {
          backTo: location.pathname,
          openSource: result.kind === 'snapshot' ? 'auto' : undefined,
        },
      });
    };
    if (result.kind !== 'bookmark') open();
    toast.show({
      message: localize(
        result.kind === 'snapshot'
          ? 'import.snapshotSaved'
          : result.kind === 'existing'
            ? 'import.duplicate'
            : 'import.saved',
      ),
      variant: 'success',
      action:
        result.kind === 'bookmark' ? { label: localize('import.view'), run: open } : undefined,
    });
  };
  const importFile = async (file: File) => {
    setFileBusy(true);
    try {
      const meta = await SnapshotDocument.parseMetadata(file);
      const [result] = await pages.importFiles(
        [{ file, url: meta.link ?? '', title: meta.title.trim() || fallbackTitle(file.name) }],
        true,
      );
      if (result?.error) {
        toast.show({ message: result.error, variant: 'error' });
        return;
      }
      if (result?.status === 'done') {
        analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
          source: 'file',
          format: snapshotFormat(file.name),
          count_bucket: '1',
        });
      }
      close();
      toast.show({
        message: localize(
          result?.status === 'ignored' ? 'import.duplicate' : 'import.snapshotSaved',
        ),
        variant: 'success',
      });
    } catch (error) {
      toast.show({ message: errorMessage(error), variant: 'error' });
    } finally {
      setFileBusy(false);
    }
  };
  const snapshotAvailable =
    !!draft.host.native && (!draft.existing || draft.existing.fileType === 'url');
  const heading = localize(
    draft.confirmation ? 'import.confirm' : books.available ? 'import.section' : 'import.heading',
  );
  if (books.sheet) return books.sheet;
  const disabled = !draft.url || busy;
  return (
    <Sheet
      open
      title={heading}
      closeLabel={localize('common.close')}
      data-testid="mobile-import-sheet"
      dismissible={!busy}
      onClose={close}
    >
      <div className="m-web-import">
        <LinkImportFields draft={draft} />
        {draft.confirmation && !draft.existing && (
          <div className="m-web-import-toggle">
            <span>
              <Star aria-hidden size={17} strokeWidth={1.75} />
              {localize('import.favorite')}
            </span>
            <Switch
              aria-label={localize('import.favorite')}
              checked={draft.favorite}
              disabled={busy}
              onChange={(v) => draft.setFavorite(v)}
            />
          </div>
        )}
        <div className="m-web-import-actions">
          <button
            type="button"
            className={snapshotAvailable ? 'm-button' : 'm-button is-primary'}
            disabled={disabled}
            data-testid="save-bookmark"
            onClick={() => void done(false)}
          >
            <Link2 aria-hidden size={16} strokeWidth={1.75} />
            {localize(draft.existing ? 'import.openExisting' : 'import.saveBookmark')}
          </button>
          {snapshotAvailable && (
            <button
              type="button"
              className="m-button is-primary"
              disabled={disabled}
              data-testid="save-snapshot"
              onClick={() => void done(true)}
            >
              <Camera aria-hidden size={16} strokeWidth={1.75} />
              {localize('import.saveSnapshot')}
            </button>
          )}
        </div>
        {!draft.confirmation && (
          <>
            <input
              ref={picker}
              type="file"
              hidden
              data-testid="mobile-snapshot-upload-input"
              aria-label={localize('import.fromFile')}
              accept=".html,.htm,.mhtml,.mht,.webarchive"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (file) void importFile(file);
              }}
            />
            <button
              type="button"
              className="m-web-import-file"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              <Upload aria-hidden size={18} strokeWidth={1.75} />
              <span>
                {localize('import.fromFile')}
                <small>{localize('import.formats')}</small>
              </span>
              <ChevronRight aria-hidden size={16} strokeWidth={1.75} />
            </button>
            {books.available && (
              <>
                {books.input}
                <button
                  className="m-web-import-file"
                  type="button"
                  disabled={busy}
                  onClick={books.choose}
                  data-testid="mobile-import-ebooks"
                >
                  <BookOpen aria-hidden size={18} strokeWidth={1.75} />
                  <span>
                    {localize('ebook.import')}
                    <small>{localize('ebook.dropDescription')}</small>
                  </span>
                  <ChevronRight aria-hidden size={16} strokeWidth={1.75} />
                </button>
              </>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
