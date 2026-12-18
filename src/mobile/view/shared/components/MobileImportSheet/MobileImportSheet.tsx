import { ChevronRight, Link2, Upload, Star } from 'lucide-react';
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
  const disabled = !draft.url || busy;
  const bookmarkLabel = localize(draft.existing ? 'import.openExisting' : 'import.saveBookmark');
  // 表单主操作放在标题行右侧：可保存快照时为保存快照，否则为保存书签或打开已有条目。
  const primaryAction = (
    <button
      type="button"
      className="m-button is-primary"
      disabled={disabled}
      data-testid={snapshotAvailable ? 'save-snapshot' : 'save-bookmark'}
      onClick={() => void done(snapshotAvailable)}
    >
      {snapshotAvailable ? localize('import.saveSnapshot') : bookmarkLabel}
    </button>
  );
  return (
    <MobileSheet
      open
      title={heading}
      testId="mobile-import-sheet"
      closeDisabled={busy}
      action={primaryAction}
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
            <MobileSwitch
              label={localize('import.favorite')}
              checked={draft.favorite}
              disabled={busy}
              onChange={(v) => draft.setFavorite(v)}
            />
          </div>
        )}
        {snapshotAvailable && (
          <button
            type="button"
            className="m-button m-web-import-secondary"
            disabled={disabled}
            data-testid="save-bookmark"
            onClick={() => void done(false)}
          >
            <Link2 aria-hidden size={16} strokeWidth={1.75} />
            {bookmarkLabel}
          </button>
        )}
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
