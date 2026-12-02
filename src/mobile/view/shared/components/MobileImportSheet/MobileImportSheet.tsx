import { Camera, ChevronRight, Link2, Upload, X, Star } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { SnapshotDocument } from '@hamsterbase-vendor/snapshot-to-html';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@/base/utils/error';
import { LinkImportFields } from '@/base/react/webpage-import/LinkImportFields/LinkImportFields';
import { fallbackTitle } from '@/core/snapshotFileName';
import { mobileReaderPath } from '@/mobile/services/routes/mobileRoutes';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileSheet } from '@/mobile/view/shared/components/MobileSheet/MobileSheet';
import { MobileSwitch } from '@/mobile/view/shared/components/MobileSwitch/MobileSwitch';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import type { WebpageImportDraft } from '@/services/webpage/common/WebpageImportDraft';
import './mobileImportSheet.css';

export function MobileImportSheet({ draft, close }: { draft: WebpageImportDraft; close(): void }) {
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
      void navigate(mobileReaderPath(result.id), { state: { backTo: location.pathname } });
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
  const heading = localize(draft.confirmation ? 'import.confirm' : 'import.heading');
  return (
    <MobileSheet
      open
      label={heading}
      testId="mobile-import-sheet"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="m-web-import">
        <header className="m-web-import-header">
          <h2>{heading}</h2>
          <button
            type="button"
            className="m-web-import-close"
            disabled={busy}
            aria-label={localize('common.close')}
            onClick={close}
          >
            <X aria-hidden size={18} strokeWidth={2} />
          </button>
        </header>
        <LinkImportFields draft={draft} />
        {draft.confirmation && !draft.existing && (
          <div className="m-web-import-toggle">
            <span>
              <Star aria-hidden size={17} strokeWidth={1.75} />
              {localize('import.favorite')}
            </span>
            <MobileSwitch
              label={localize('import.favorite')}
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
            disabled={!draft.url || busy}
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
              disabled={!draft.url || busy}
              data-testid="save-snapshot"
              onClick={() => void done(true)}
            >
              <Camera aria-hidden size={16} strokeWidth={1.75} />
              {localize('import.saveSnapshot')}
            </button>
          )}
        </div>
        {draft.confirmation && draft.host.native && (
          <p className="m-web-import-hint">{localize('import.captureHint')}</p>
        )}
        {!draft.confirmation && (
          <>
            <input
              ref={picker}
              type="file"
              hidden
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
          </>
        )}
      </div>
    </MobileSheet>
  );
}
