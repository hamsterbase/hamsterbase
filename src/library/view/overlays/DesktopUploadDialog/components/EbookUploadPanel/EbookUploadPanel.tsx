import { useRef } from 'react';
import { BookOpen, Check, X } from 'lucide-react';
import { IconButton, Spinner } from '@hamsterbase-modules/ui';
import { EBOOK_FILE_ACCEPT } from '@/base/ebook-reader/ebookImport';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import { formatBytes } from '@/base/utils/formatBytes';
import { utilityStyles } from '@/library/view/shared/styles/utilityStyles';
import { dialogStyles } from '@/library/view/overlays/DesktopUploadDialog/styles/dialogStyles';
import type { DesktopUploadDialogController } from '@/library/view/overlays/DesktopUploadDialog/components/DesktopUploadDialogController';

export interface EbookUploadPanelProps {
  readonly controller: DesktopUploadDialogController;
}

export function EbookUploadPanel({ controller }: EbookUploadPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const locale = getCurrentLocale();
  return (
    <>
      <div
        className={dialogStyles.ImportArea}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          controller.addEbookFiles(event.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          className={dialogStyles.FileInput}
          type="file"
          accept={EBOOK_FILE_ACCEPT}
          multiple
          disabled={controller.busy}
          aria-label={localize('ebook.import')}
          data-testid="ebook-upload-input"
          onChange={(event) => {
            if (event.target.files) controller.addEbookFiles(event.target.files);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          className={dialogStyles.Picker}
          disabled={controller.busy}
          onClick={() => inputRef.current?.click()}
        >
          <BookOpen aria-hidden className={dialogStyles.DropIcon} strokeWidth={1.5} />
          <span className="min-w-0">
            <span className={dialogStyles.DropTitle}>{localize('ebook.dropTitle')}</span>
            <span className={dialogStyles.Description}>{localize('ebook.dropDescription')}</span>
          </span>
        </button>
        {controller.ebookDrafts.length > 0 ? (
          <div className={dialogStyles.Queue}>
            {controller.ebookDrafts.map((draft) => (
              <div
                key={draft.key}
                className={cx(
                  dialogStyles.File,
                  draft.status === 'ignored' && dialogStyles.FileIgnored,
                  (draft.status === 'done' || draft.status === 'restored') && dialogStyles.FileDone,
                  draft.status === 'error' && dialogStyles.FileError,
                )}
                data-testid="ebook-upload-file"
              >
                <BookOpen className={dialogStyles.FileIcon} size={16} strokeWidth={1.6} />
                <span className={dialogStyles.FileBody}>
                  <span
                    className={cx(
                      dialogStyles.FileName,
                      draft.status === 'ignored' && dialogStyles.FileNameIgnored,
                    )}
                  >
                    {draft.file.name}
                  </span>
                  <span className={dialogStyles.FileMeta}>
                    {formatBytes(draft.file.size, locale)}
                    {draft.status === 'ignored' ? ` · ${localize('ebook.duplicate')}` : ''}
                    {draft.error ? ` · ${draft.error}` : ''}
                  </span>
                </span>
                <span className={dialogStyles.FileActions}>
                  {draft.status === 'uploading' ? (
                    <span className={dialogStyles.FileStatus}>
                      <Spinner size="sm" strokeWidth={2} />
                      {localize('upload.saving')}
                    </span>
                  ) : null}
                  {draft.status === 'ignored' ? (
                    <span className={dialogStyles.FileStatus}>{localize('upload.ignored')}</span>
                  ) : null}
                  {draft.status === 'done' || draft.status === 'restored' ? (
                    <span className={dialogStyles.FileStatus}>
                      <Check size={14} strokeWidth={1.8} />
                      {localize(draft.status === 'done' ? 'upload.imported' : 'ebook.restored')}
                    </span>
                  ) : null}
                  {draft.status !== 'uploading' ? (
                    <IconButton
                      aria-label={`${localize('upload.remove')} ${draft.file.name}`}
                      disabled={controller.busy}
                      variant="ghost"
                      onClick={() => controller.removeEbook(draft.key)}
                    >
                      <X size={14} strokeWidth={1.7} />
                    </IconButton>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {controller.notice ? (
        <div className={dialogStyles.Notice} role="status">
          {controller.notice}
        </div>
      ) : null}
      {controller.error ? (
        <div className={utilityStyles.ErrorBox} role="alert">
          {controller.error}
        </div>
      ) : null}
    </>
  );
}
