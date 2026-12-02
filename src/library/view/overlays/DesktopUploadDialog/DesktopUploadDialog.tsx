import { formatBytes } from '@/base/utils/formatBytes';
import { Button, Dialog, Divider, IconButton, Input, Spinner } from '@hamsterbase/ui';
import { useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { Check, FileText, Pencil, TriangleAlert, Upload, X } from 'lucide-react';
import { useService } from '@/base/react/useService';
import { cx } from '@/base/styles/cx';
import { utilityStyles } from '@/library/view/shared/styles/utilityStyles';
import { dialogStyles } from '@/library/view/overlays/DesktopUploadDialog/styles/dialogStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import {
  DESKTOP_UPLOAD_DIALOG_ID,
  DesktopUploadDialogController,
} from '@/library/view/overlays/DesktopUploadDialog/components/DesktopUploadDialogController';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { DESKTOP_SETTINGS_ACCOUNT_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { FREE_WEBPAGE_LIMIT } from '@/services/webpage/common/webpageService';

export function DesktopUploadDialog() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const locale = getCurrentLocale();
  const location = useLocation();
  const desktopOverlayService = useService(IDesktopOverlayService);
  useWatchEvent(desktopOverlayService.onOverlayChange);
  const controller =
    desktopOverlayService.getOverlay<DesktopUploadDialogController>(DESKTOP_UPLOAD_DIALOG_ID);
  useWatchEvent(controller?.onDidChange);
  if (!controller) return null;
  const count = controller.importableCount;
  const limitReached = controller.limitReached;

  return (
    <Dialog
      title={localize('upload.title')}
      busy={controller.busy}
      zIndex={controller.zIndex}
      closeLabel={localize('common.close')}
      data-testid={desktopTestIds.uploadDialog}
      onClose={() => controller.close()}
      footer={
        <div className={dialogStyles.FooterActions}>
          <Button disabled={controller.busy} variant="secondary" onClick={() => controller.close()}>
            {localize('common.cancel')}
          </Button>
          <Button
            disabled={count === 0 || controller.parsing || limitReached}
            loading={controller.busy}
            data-testid={desktopTestIds.uploadSubmit}
            size="md"
            icon={<Upload size={15} strokeWidth={1.8} />}
            onClick={() => void controller.upload()}
          >
            {controller.busy
              ? localize('upload.uploading')
              : count === 0
                ? localize('upload.submit')
                : localize('upload.start', { count })}
          </Button>
        </div>
      }
    >
      {limitReached ? (
        <div className={dialogStyles.LimitBanner} role="status">
          <div className={dialogStyles.LimitBannerBody}>
            <TriangleAlert
              aria-hidden
              size={14}
              strokeWidth={1.8}
              className={dialogStyles.LimitBannerIcon}
            />
            <p className={dialogStyles.LimitBannerText}>
              {localize('account.limitReached', { limit: FREE_WEBPAGE_LIMIT })}
            </p>
          </div>
          {!controller.busy ? (
            <Link
              className={dialogStyles.LimitBannerLink}
              to={DESKTOP_SETTINGS_ACCOUNT_PATH}
              state={{ returnTo: location.pathname + location.search }}
              onClick={() => controller.close()}
            >
              {localize('upload.openAccount')}
            </Link>
          ) : null}
        </div>
      ) : null}
      <div
        className={dialogStyles.ImportArea}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          controller.addFiles(event.dataTransfer.files);
        }}
      >
        <input
          ref={fileInputRef}
          className={dialogStyles.FileInput}
          type="file"
          accept=".mhtml,.mht,.webarchive,.html,.htm,text/html,multipart/related"
          multiple
          disabled={controller.busy}
          aria-label={localize('upload.chooseFiles')}
          data-testid={desktopTestIds.uploadInput}
          onChange={(event) => {
            if (event.target.files) controller.addFiles(event.target.files);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          className={dialogStyles.Picker}
          disabled={controller.busy}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload aria-hidden className={dialogStyles.DropIcon} strokeWidth={1.5} />
          <span className="min-w-0">
            <span className={dialogStyles.DropTitle}>{localize('upload.dropTitle')}</span>
            <span className={dialogStyles.Description}>{localize('upload.dropDescription')}</span>
          </span>
        </button>

        {controller.drafts.length > 0 ? (
          <div className={dialogStyles.Queue}>
            {controller.drafts.map((draft) => (
              <div
                className={cx(
                  dialogStyles.File,
                  draft.status === 'ignored' && dialogStyles.FileIgnored,
                  draft.status === 'done' && dialogStyles.FileDone,
                  draft.status === 'error' && dialogStyles.FileError,
                )}
                data-testid={desktopTestIds.uploadFile}
                key={draft.key}
              >
                <FileText className={dialogStyles.FileIcon} size={16} strokeWidth={1.6} />
                <span className={dialogStyles.FileBody}>
                  <span
                    className={cx(
                      dialogStyles.FileName,
                      draft.status === 'ignored' && dialogStyles.FileNameIgnored,
                    )}
                    data-testid={desktopTestIds.uploadFileTitle}
                  >
                    {draft.title}
                  </span>
                  <span className={dialogStyles.FileMeta}>
                    {draft.url ? (
                      <span data-testid={desktopTestIds.uploadFileUrl}>{draft.url}</span>
                    ) : draft.status === 'ready' && !draft.restoresWebpage ? (
                      <span className={dialogStyles.FileWarning}>
                        <TriangleAlert size={12} strokeWidth={1.8} />
                        {localize('upload.urlMissing')}
                      </span>
                    ) : null}
                    {` · ${formatBytes(draft.file.size, locale)}`}
                    {draft.error ? ` · ${draft.error}` : ''}
                  </span>
                </span>

                <span className={dialogStyles.FileActions}>
                  {draft.status === 'parsing' ? (
                    <span className={dialogStyles.FileStatus}>
                      <Spinner size="sm" strokeWidth={2} />
                      {localize('upload.parsing')}
                    </span>
                  ) : null}
                  {draft.status === 'uploading' ? (
                    <span className={dialogStyles.FileStatus}>
                      <Spinner size="sm" strokeWidth={2} />
                      {localize('upload.saving')}
                    </span>
                  ) : null}
                  {draft.status === 'ignored' ? (
                    <span
                      className={dialogStyles.FileStatus}
                      data-testid={desktopTestIds.uploadDuplicate}
                    >
                      {localize('upload.ignored')}
                    </span>
                  ) : null}
                  {draft.status === 'done' ? (
                    <span className={dialogStyles.FileStatus}>
                      <Check size={14} strokeWidth={1.8} />
                      {localize('upload.imported')}
                    </span>
                  ) : null}
                  {draft.status === 'ready' && draft.restoresWebpage ? (
                    <span className={dialogStyles.FileStatus}>
                      {localize('upload.willRestore')}
                    </span>
                  ) : null}
                  {draft.status === 'ready' && !draft.restoresWebpage ? (
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label={
                        controller.editingKey === draft.key
                          ? localize('common.save')
                          : localize('upload.edit')
                      }
                      title={
                        controller.editingKey === draft.key
                          ? localize('common.save')
                          : localize('upload.edit')
                      }
                      data-testid={desktopTestIds.uploadEdit}
                      onClick={() =>
                        controller.editingKey === draft.key
                          ? controller.finishEditing()
                          : controller.edit(draft.key)
                      }
                    >
                      {controller.editingKey === draft.key ? (
                        <Check aria-hidden size={14} strokeWidth={1.8} />
                      ) : (
                        <Pencil aria-hidden size={14} strokeWidth={1.7} />
                      )}
                    </IconButton>
                  ) : null}
                  {draft.status !== 'uploading' ? (
                    <IconButton
                      aria-label={`${localize('upload.remove')} ${draft.file.name}`}
                      disabled={controller.busy}
                      variant="ghost"
                      onClick={() => controller.remove(draft.key)}
                    >
                      <X size={14} strokeWidth={1.7} />
                    </IconButton>
                  ) : null}
                </span>
                {controller.editingKey === draft.key ? (
                  <span className={dialogStyles.FileEditor}>
                    <Divider edge="top" />
                    <label className={dialogStyles.EditorField}>
                      <span className={dialogStyles.EditorLabel}>
                        {localize('upload.fieldTitle')}
                      </span>
                      <Input
                        className={dialogStyles.EditorInput}
                        value={draft.title}
                        data-testid={desktopTestIds.uploadEditTitle}
                        onChange={(event) =>
                          controller.updateMetadata(draft.key, { title: event.target.value })
                        }
                      />
                    </label>
                    <label className={dialogStyles.EditorField}>
                      <span className={dialogStyles.EditorLabel}>
                        {localize('upload.fieldUrl')}
                      </span>
                      <Input
                        className={dialogStyles.EditorInput}
                        value={draft.url}
                        placeholder={localize('upload.urlPlaceholder')}
                        data-testid={desktopTestIds.uploadEditUrl}
                        onChange={(event) =>
                          controller.updateMetadata(draft.key, { url: event.target.value })
                        }
                      />
                    </label>
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {controller.notice ? (
        <div
          className={dialogStyles.Notice}
          role="status"
          data-testid={desktopTestIds.uploadNotice}
        >
          {controller.notice}
        </div>
      ) : null}
      {controller.error ? (
        <div className={utilityStyles.ErrorBox} role="alert">
          {controller.error}
        </div>
      ) : null}
    </Dialog>
  );
}
