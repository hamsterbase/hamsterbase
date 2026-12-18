import { formatBytes } from '@/base/utils/formatBytes';
import {
  Button,
  Checkbox,
  Dialog,
  Divider,
  IconButton,
  Input,
  Segmented,
  Spinner,
} from '@hamsterbase-modules/ui';
import { useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import {
  BookOpen,
  Camera,
  Link2,
  Check,
  FileText,
  Pencil,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { useService } from '@/base/react/useService';
import { cx } from '@/base/styles/cx';
import { utilityStyles } from '@/library/view/shared/styles/utilityStyles';
import { dialogStyles } from '@/library/view/overlays/DesktopUploadDialog/styles/dialogStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import {
  DESKTOP_UPLOAD_DIALOG_ID,
  DesktopUploadDialogController,
  type DesktopUploadTab,
} from '@/library/view/overlays/DesktopUploadDialog/components/DesktopUploadDialogController';
import { EbookUploadPanel } from '@/library/view/overlays/DesktopUploadDialog/components/EbookUploadPanel/EbookUploadPanel';
import { IDesktopOverlayService } from '@hamsterbase/workbench';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { DESKTOP_SETTINGS_ACCOUNT_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { FREE_LIBRARY_LIMIT } from '@/services/library/common/freeLibraryLimit';

import { LinkImportFields } from '@/base/react/webpage-import/LinkImportFields/LinkImportFields';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { ICommandService } from '@hamsterbase/foundation/commands';
import {
  DESKTOP_EBOOKS_PATH,
  desktopWebpagePath,
} from '@/library/services/desktop-routes/desktopRoutes';

export function DesktopUploadDialog() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const locale = getCurrentLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const commands = useService(ICommandService);
  const interaction = useService(IWebpageInteractionService);
  const desktopOverlayService = useService(IDesktopOverlayService);
  useWatchEvent(desktopOverlayService.onOverlayChange);
  const controller =
    desktopOverlayService.getOverlay<DesktopUploadDialogController>(DESKTOP_UPLOAD_DIALOG_ID);
  useWatchEvent(controller?.onDidChange);
  if (!controller) return null;
  const draft = controller.link;
  const linkTab = controller.tab === 'link';
  const ebookTab = controller.tab === 'ebook';
  const importEbooks = async () => {
    const imported = await controller.uploadEbooks();
    if (imported === 0) return;
    const view = () => void navigate(DESKTOP_EBOOKS_PATH);
    void commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
      message: localize('ebook.imported', { count: imported }),
      variant: 'success',
      action: location.pathname.startsWith(DESKTOP_EBOOKS_PATH)
        ? undefined
        : { label: localize('import.view'), onClick: view },
    });
  };
  const ebookCount = controller.ebookImportableCount;
  const snapshotAvailable =
    !!draft.host.native && (!draft.existing || draft.existing.fileType === 'url');
  const save = async (snapshot: boolean) => {
    const result = await draft.submit(snapshot);
    if (!result || controller.disposed) return;
    controller.close();
    if (result.kind === 'snapshot') interaction.setPreferredReaderMode('reader');
    const open = () => {
      void navigate(desktopWebpagePath(result.id), {
        state: result.kind === 'snapshot' ? 'auto' : undefined,
      });
    };
    if (result.kind !== 'bookmark') open();
    void commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
      message: localize(
        result.kind === 'snapshot'
          ? 'import.snapshotSaved'
          : result.kind === 'existing'
            ? 'import.duplicate'
            : 'import.saved',
      ),
      variant: 'success',
      action:
        result.kind === 'bookmark' ? { label: localize('import.view'), onClick: open } : undefined,
    });
  };
  const count = controller.importableCount;
  const limitReached = controller.limitReached;

  return (
    <Dialog
      title={localize(
        linkTab ? (draft.confirmation ? 'import.confirm' : 'import.heading') : 'upload.title',
      )}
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
          {ebookTab ? (
            <Button
              disabled={ebookCount === 0 || limitReached}
              loading={controller.busy}
              data-testid="ebook-upload-submit"
              size="md"
              icon={<Upload size={15} strokeWidth={1.8} />}
              onClick={() => void importEbooks()}
            >
              {controller.busy
                ? localize('ebook.importing')
                : ebookCount === 0
                  ? localize('upload.submit')
                  : localize('ebook.importStart', { count: ebookCount })}
            </Button>
          ) : linkTab ? (
            <>
              <Button
                variant={snapshotAvailable ? 'secondary' : 'primary'}
                disabled={controller.busy || !draft.url}
                data-testid="save-bookmark"
                icon={<Link2 aria-hidden size={14} strokeWidth={1.75} />}
                onClick={() => void save(false)}
              >
                {localize(draft.existing ? 'import.openExisting' : 'import.saveBookmark')}
              </Button>
              {snapshotAvailable && (
                <Button
                  disabled={controller.busy || !draft.url}
                  data-testid="save-snapshot"
                  icon={<Camera aria-hidden size={14} strokeWidth={1.75} />}
                  onClick={() => void save(true)}
                >
                  {localize('import.saveSnapshot')}
                </Button>
              )}
            </>
          ) : (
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
          )}
        </div>
      }
    >
      {!draft.confirmation && (
        <div className={dialogStyles.Tabs}>
          <Segmented<DesktopUploadTab>
            aria-label={localize(controller.ebooksAvailable ? 'import.section' : 'import.heading')}
            value={controller.tab}
            items={[
              {
                value: 'files',
                label: localize('import.filesTab'),
                icon: <FileText aria-hidden size={13} strokeWidth={1.5} />,
              },
              ...(controller.ebooksAvailable
                ? [
                    {
                      value: 'ebook' as const,
                      label: localize('ebook.importTab'),
                      icon: <BookOpen aria-hidden size={13} strokeWidth={1.5} />,
                    },
                  ]
                : []),
              {
                value: 'link',
                label: localize('import.linkTab'),
                icon: <Link2 aria-hidden size={13} strokeWidth={1.5} />,
              },
            ]}
            onChange={(tab) => controller.setTab(tab)}
          />
        </div>
      )}
      {!linkTab && limitReached ? (
        <div className={dialogStyles.LimitBanner} role="status">
          <div className={dialogStyles.LimitBannerBody}>
            <TriangleAlert
              aria-hidden
              size={14}
              strokeWidth={1.8}
              className={dialogStyles.LimitBannerIcon}
            />
            <p className={dialogStyles.LimitBannerText}>
              {localize('account.limitReached', { limit: FREE_LIBRARY_LIMIT })}
            </p>
          </div>
          {!controller.busy && draft.host.native?.platform !== 'ios' ? (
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
      {ebookTab ? (
        <EbookUploadPanel controller={controller} />
      ) : linkTab ? (
        <>
          <LinkImportFields draft={draft} />
          {draft.confirmation && !draft.existing && (
            <label className={dialogStyles.FavoriteOption}>
              <Checkbox
                checked={draft.favorite}
                onChange={(e) => draft.setFavorite(e.currentTarget.checked)}
              />
              {localize('import.favorite')}
            </label>
          )}
        </>
      ) : (
        <>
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
                <span className={dialogStyles.Description}>
                  {localize('upload.dropDescription')}
                </span>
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
        </>
      )}
    </Dialog>
  );
}
