import { webpageDomain, type CatalogEntry } from '@hamsterbase/domain';
import { Star } from 'lucide-react';
import { WebpageKindIcon } from '@/base/react/webpage-import/WebpageKindIcon/WebpageKindIcon';
import { LibraryRowButton } from '@/library/view/shared/components/LibraryRowButton/LibraryRowButton';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { useMenu } from '@/library/view/shared/hooks/useMenu';
import type { RowComponentProps } from 'react-window';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import { listStyles } from '@/library/view/modules/WebpageList/styles/listStyles';
import type { WebpageRowMetrics } from '@/library/view/modules/WebpageList/view-models/WebpageRowMetrics';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';

export function DesktopWebpageRow({
  ariaAttributes,
  dateFormatter,
  index,
  listFocused,
  onSelect,
  selectedId,
  style,
  webpages,
}: RowComponentProps<DesktopWebpageRowProps>) {
  const webpage = webpages[index]!;
  const menu = useMenu(desktopMenus.webpageActions, { webpage, row: true });
  const selected = webpage.id === selectedId;
  return (
    <div {...ariaAttributes} className={listStyles.ItemRow} style={style}>
      <LibraryRowButton
        menuItems={menu}
        menuLabel={localize('webpage.actions')}
        className={cx(
          listStyles.Item,
          selected
            ? listFocused
              ? listStyles.ItemSelectedFocused
              : listStyles.ItemSelected
            : listStyles.ItemRest,
        )}
        aria-current={selected ? 'true' : undefined}
        data-webpage-list-item=""
        data-testid={desktopTestIds.webpageItem}
        onClick={() => onSelect(webpage.id)}
        tabIndex={-1}
      >
        <span
          className={cx(
            listStyles.ItemTitle,
            webpage.isRead && !selected ? listStyles.ItemTitleMuted : listStyles.ItemTitleInk,
          )}
          title={webpage.title}
        >
          {webpage.isOpened ? null : <span className={listStyles.UnopenedDot} aria-hidden />}
          {webpage.title}
        </span>
        <span className={listStyles.ItemMeta}>
          <WebpageKindIcon fileType={webpage.fileType} size={11} strokeWidth={1.5} />
          <span className={listStyles.ItemDomain}>
            {webpageDomain(webpage.url) || localize('library.localSnapshot')}
          </span>
          <span className={listStyles.ItemMetaTrail}>
            {webpage.isFavorite ? (
              <Star
                aria-hidden
                size={10.5}
                strokeWidth={1.7}
                fill="currentColor"
                className={listStyles.FavoriteIcon}
              />
            ) : null}
            <span className={listStyles.ItemDate}>{dateFormatter.format(webpage.importedAt)}</span>
          </span>
        </span>
      </LibraryRowButton>
    </div>
  );
}

export interface DesktopWebpageRowProps {
  readonly dateFormatter: Intl.DateTimeFormat;
  readonly listFocused: boolean;
  readonly metrics: WebpageRowMetrics;
  readonly onSelect: (webpageId: string) => void;
  readonly selectedId?: string;
  readonly titleWidth: number;
  readonly webpages: readonly CatalogEntry[];
}
