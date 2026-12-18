import type { EbookCatalogEntry } from '@hamsterbase/domain';
import { CloudDownload, Star, Trash2 } from 'lucide-react';
import { LibraryRowButton } from '@/library/view/shared/components/LibraryRowButton/LibraryRowButton';
import { EbookCover } from '@/base/react/EbookCover/EbookCover';
import { EbookFormatIcon } from '@/base/react/EbookFormatIcon/EbookFormatIcon';
import { ebookAuthorsLabel, ebookProgressLabel } from '@/base/ebook-reader/ebookLabels';
import { localize } from '@/base/locales/nls';
import { ebookShelfStyles } from '@/library/view/modules/EbookShelf/styles/ebookShelfStyles';

export interface EbookShelfRowProps {
  readonly entry: EbookCatalogEntry;
  readonly selected: boolean;
  readonly coverUrl?: string;
  readonly onOpen: () => void;
  readonly onToggleFavorite: () => void;
  readonly onDelete: () => void;
}

export function EbookShelfRow({
  entry,
  selected,
  coverUrl,
  onOpen,
  onToggleFavorite,
  onDelete,
}: EbookShelfRowProps) {
  const ratio = entry.ratio ?? 0;
  const authors = ebookAuthorsLabel(entry.authors);
  const menuItems = [
    {
      id: 'favorite',
      label: localize(entry.isFavorite ? 'ebook.removeFavorite' : 'ebook.addFavorite'),
      icon: <Star size={14} strokeWidth={1.6} fill={entry.isFavorite ? 'currentColor' : 'none'} />,
      onSelect: onToggleFavorite,
    },
    {
      id: 'delete',
      label: localize('ebook.delete'),
      icon: <Trash2 size={14} strokeWidth={1.6} />,
      danger: true,
      onSelect: onDelete,
    },
  ];
  return (
    <div
      className={ebookShelfStyles.Row}
      data-testid="ebook-shelf-row"
      data-file-type={entry.fileType}
      data-selected={selected}
      data-favorite={entry.isFavorite || undefined}
    >
      <LibraryRowButton
        menuItems={menuItems}
        menuLabel={localize('ebook.actions')}
        className={ebookShelfStyles.RowLink}
        data-ebook-shelf-item=""
        aria-label={`${localize('ebook.open')} ${entry.title}`}
        aria-current={selected ? 'page' : undefined}
        onClick={onOpen}
      />
      <span className={ebookShelfStyles.RowCover}>
        <EbookCover url={coverUrl} title={entry.title} seed={entry.id} width={40} />
      </span>
      <span className={ebookShelfStyles.RowBody}>
        <span className={ebookShelfStyles.RowTitle} title={entry.title}>
          {entry.title}
        </span>
        <span className={ebookShelfStyles.RowMeta}>
          <EbookFormatIcon fileType={entry.fileType} />
          <span aria-hidden className={ebookShelfStyles.RowMetaDot}>
            ·
          </span>
          <span className={ebookShelfStyles.RowAuthors} title={authors}>
            {authors}
          </span>
          <span className={ebookShelfStyles.RowMetaTrail}>
            {entry.isFavorite ? (
              <Star
                role="img"
                aria-label={localize('library.favorites')}
                size={10.5}
                strokeWidth={1.7}
                fill="currentColor"
                className={ebookShelfStyles.FavoriteIcon}
              />
            ) : null}
            {entry.remoteOnly ? (
              <CloudDownload
                role="img"
                aria-label={localize('ebook.remoteOnly')}
                size={12}
                strokeWidth={1.7}
              />
            ) : null}
            <span className={ebookShelfStyles.RowProgressLabel}>{ebookProgressLabel(entry)}</span>
          </span>
        </span>
        {ratio > 0 ? (
          <span className={ebookShelfStyles.Progress} aria-hidden>
            <span
              className={ebookShelfStyles.ProgressBar}
              style={{ width: `${Math.min(100, Math.max(2, ratio * 100))}%` }}
            />
          </span>
        ) : null}
      </span>
    </div>
  );
}
