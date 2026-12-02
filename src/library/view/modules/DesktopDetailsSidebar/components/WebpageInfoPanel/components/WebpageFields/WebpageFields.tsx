import { ICommandService } from '@hamsterbase/foundation/commands';
import { IconButton, InlineEdit } from '@hamsterbase/ui';
import { Download, ExternalLink } from 'lucide-react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@/base/utils/error';
import { formatBytes } from '@/base/utils/formatBytes';
import { normalizeHttpUrlInput, parseHttpUrl, splitUrlForDisplay } from '@/core/webpageUrl';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import type { CatalogEntry } from '@/core/documentModels';
import { WebpageTags } from '@/library/view/modules/DesktopDetailsSidebar/components/WebpageTags/WebpageTags';
import { webpageInfoStyles } from '@/library/view/modules/DesktopDetailsSidebar/styles/webpageInfoStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useService } from '@/base/react/useService';

export function WebpageFields({ webpage }: { readonly webpage: CatalogEntry }) {
  const webpageService = useService(IWebpageService);
  const commands = useService(ICommandService);
  const interaction = useService(IWebpageInteractionService);
  useWatchEvent(interaction.onDidChangeExport);
  const busy = interaction.isExporting(webpage.id);
  const locale = getCurrentLocale();
  const tags = webpage.tags.filter((tag) => tag.trim());
  const originalUrl = parseHttpUrl(webpage.url);
  const formattedImportedAt = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(webpage.importedAt);

  const reportSaveError = async (cause: unknown) => {
    await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
      message: localize('webpage.saveFailed'),
      description: errorMessage(cause),
      variant: 'error',
    });
  };

  return (
    <div className={webpageInfoStyles.Fields}>
      <div className={webpageInfoStyles.Scroll}>
        <div className={webpageInfoStyles.HeaderGroup}>
          <InlineEdit
            as="h2"
            textClassName={webpageInfoStyles.TitleText}
            value={webpage.title}
            ariaLabel={localize('webpage.editTitleAria', { value: webpage.title })}
            inputAriaLabel={localize('library.webpageTitle')}
            data-testid={desktopTestIds.webpageInfoTitle}
            inputProps={{ 'data-testid': 'desktop-webpage-info-title-input' }}
            restoreEmptyOnBlur
            validate={(draft) => {
              const trimmed = draft.trim();
              return trimmed ? { value: trimmed } : { error: localize('webpage.titleRequired') };
            }}
            onSave={(nextTitle) => webpageService.updateTitle(nextTitle, webpage.id)}
            onSaveError={reportSaveError}
          />

          <InlineEdit
            as="p"
            textClassName={webpageInfoStyles.UrlText}
            editorClassName={webpageInfoStyles.UrlEditor}
            value={webpage.url}
            placeholder={localize('webpage.addUrlPlaceholder')}
            ariaLabel={
              webpage.url
                ? localize('webpage.editUrlAria', { value: webpage.url })
                : localize('webpage.editUrlEmptyAria')
            }
            inputAriaLabel={localize('library.webpageUrl')}
            data-testid={desktopTestIds.webpageInfoUrl}
            inputProps={{ 'data-testid': 'desktop-webpage-info-url-input' }}
            onMetaClick={originalUrl ? () => interaction.openOriginal(originalUrl) : undefined}
            trailing={
              originalUrl ? (
                <IconButton
                  variant="inline"
                  size="xs"
                  className={webpageInfoStyles.InlineAction}
                  aria-label={localize('webpage.openOriginal')}
                  title={localize('webpage.openOriginal')}
                  onClick={(event) => {
                    event.stopPropagation();
                    interaction.openOriginal(originalUrl);
                  }}
                >
                  <ExternalLink aria-hidden strokeWidth={1.5} />
                </IconButton>
              ) : null
            }
            display={(currentUrl) => {
              const parts = splitUrlForDisplay(currentUrl);
              if (!parts) return currentUrl;
              return (
                <>
                  <span>{parts.prefix}</span>
                  <span className={webpageInfoStyles.UrlHost}>{parts.host}</span>
                  <span>{parts.suffix}</span>
                </>
              );
            }}
            validate={(draft) => {
              if (!draft.trim()) return { value: '' };
              const url = normalizeHttpUrlInput(draft);
              return url ? { value: url } : { error: localize('webpage.urlInvalid') };
            }}
            onSave={(nextUrl) => webpageService.updateUrl(nextUrl, webpage.id)}
            onSaveError={reportSaveError}
          />
        </div>

        <dl className={webpageInfoStyles.Scroll}>
          <div className={webpageInfoStyles.TagSection}>
            <dt className={webpageInfoStyles.TagSectionTitle}>{localize('library.webpageTags')}</dt>
            <dd
              className={webpageInfoStyles.TagSectionContent}
              data-testid={desktopTestIds.webpageInfoTags}
            >
              <WebpageTags key={webpage.id} tags={tags} />
            </dd>
          </div>
          <div className={webpageInfoStyles.TagSection}>
            <dt className={webpageInfoStyles.TagSectionTitle}>{localize('library.snapshot')}</dt>
            <dd className={webpageInfoStyles.SnapshotMeta}>
              <div className={webpageInfoStyles.SnapshotMetaRow}>
                <span>
                  {webpage.fileType === 'webarchive'
                    ? 'WebArchive'
                    : webpage.fileType.toUpperCase()}
                </span>
                <span aria-hidden className="text-faint">
                  ·
                </span>
                <span>{formatBytes(webpage.size, locale)}</span>
                {webpage.fileType !== 'url' && (
                  <IconButton
                    variant="inline"
                    size="xs"
                    loading={busy}
                    className={webpageInfoStyles.InlineAction}
                    aria-label={localize('snapshot.export')}
                    title={localize(busy ? 'snapshot.exporting' : 'snapshot.export')}
                    onClick={() => void interaction.exportSnapshot(webpage.id)}
                  >
                    <Download aria-hidden strokeWidth={1.5} />
                  </IconButton>
                )}
              </div>
              <time dateTime={new Date(webpage.importedAt).toISOString()}>
                {localize('snapshot.addedAtDate', { date: formattedImportedAt })}
              </time>
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
