import { WebpageKindIcon } from '@/base/react/webpage-import/WebpageKindIcon/WebpageKindIcon';
import { CloudDownload, Star } from 'lucide-react';
import { Link } from 'react-router';
import { localize } from '@/base/locales/nls';
import type { CatalogEntry } from '@/core/documentModels';
import { webpageDomain } from '@/core/filter/webpageRules';
import {
  mobileReaderPath,
  type MobileReaderLocationState,
} from '@/mobile/services/routes/mobileRoutes';

export interface MobileWebpageRowProps {
  readonly webpage: CatalogEntry;
  readonly dateFormatter: Intl.DateTimeFormat;
  readonly snippet?: string;
  readonly showUnreadDot?: boolean;
  readonly readerState?: MobileReaderLocationState;
}

export function MobileWebpageRow({
  webpage,
  dateFormatter,
  snippet,
  showUnreadDot = true,
  readerState,
}: MobileWebpageRowProps) {
  const domain = webpageDomain(webpage.url) || localize('library.localSnapshot');

  return (
    <li className="m-article-item" data-testid="mobile-webpage-item">
      <Link to={mobileReaderPath(webpage.id)} state={readerState} className="m-article-link">
        <div className="m-article-title-row">
          {showUnreadDot && !webpage.isRead ? <span className="m-unread-dot" aria-hidden /> : null}
          <div className={webpage.isRead ? 'm-article-title is-read' : 'm-article-title'}>
            {webpage.title}
          </div>
        </div>

        {snippet && <div className="m-article-snippet">{snippet}</div>}
        <div className="m-article-meta">
          <WebpageKindIcon fileType={webpage.fileType} />
          <span className="m-article-domain">{domain}</span>
          <span aria-hidden>·</span>
          <span>{dateFormatter.format(webpage.importedAt)}</span>
          {webpage.remoteOnly && (
            <span className="m-remote-only">
              <CloudDownload aria-hidden size={13} /> {localize('mobile.remoteOnly')}
            </span>
          )}
          {webpage.isFavorite ? (
            <Star
              aria-hidden
              size={11}
              strokeWidth={1.8}
              fill="currentColor"
              className="m-star-icon"
            />
          ) : null}
        </div>
      </Link>
    </li>
  );
}
