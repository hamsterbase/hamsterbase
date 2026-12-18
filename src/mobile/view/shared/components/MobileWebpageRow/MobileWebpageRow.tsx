import { webpageDomain, type CatalogEntry } from '@hamsterbase/domain';
import type { CSSProperties } from 'react';
import { WebpageKindIcon } from '@/base/react/webpage-import/WebpageKindIcon/WebpageKindIcon';
import { CloudDownload, Star } from 'lucide-react';
import { Link } from 'react-router';
import { localize } from '@/base/locales/nls';
import {
  mobileReaderPath,
  type MobileReaderLocationState,
} from '@/mobile/services/routes/mobileRoutes';
import { MobileSearchHighlight } from '@/mobile/view/shared/components/MobileSearchHighlight/MobileSearchHighlight';

export interface MobileWebpageRowProps {
  readonly webpage: CatalogEntry;
  readonly dateFormatter: Intl.DateTimeFormat;
  readonly snippet?: string;
  readonly readerState?: MobileReaderLocationState;
  /** 搜索结果中需要高亮的关键词，标题、正文片段和域名中的匹配部分会被标出。 */
  readonly highlightTerms?: readonly string[];
  readonly onOpen?: () => void;
  readonly index?: number;
  readonly totalCount?: number;
  readonly style?: CSSProperties;
}

export function MobileWebpageRow({
  webpage,
  dateFormatter,
  snippet,
  readerState,
  highlightTerms,
  onOpen,
  index,
  totalCount,
  style,
}: MobileWebpageRowProps) {
  const domain = webpageDomain(webpage.url) || localize('library.localSnapshot');

  return (
    <li
      className="m-article-item"
      data-testid="mobile-webpage-item"
      data-has-divider={index !== undefined && index > 0 ? '' : undefined}
      aria-posinset={index !== undefined ? index + 1 : undefined}
      aria-setsize={totalCount}
      style={style}
    >
      <Link
        to={mobileReaderPath(webpage.id)}
        state={readerState}
        className="m-article-link"
        onClick={onOpen}
      >
        <div className="m-article-title-row">
          {!webpage.isOpened && <span className="m-unopened-dot" aria-hidden />}
          <div className={webpage.isRead ? 'm-article-title is-read' : 'm-article-title'}>
            <MobileSearchHighlight text={webpage.title} terms={highlightTerms} />
          </div>
        </div>

        {snippet && (
          <div className="m-article-snippet">
            <MobileSearchHighlight text={snippet} terms={highlightTerms} />
          </div>
        )}
        <div className="m-article-meta">
          <WebpageKindIcon fileType={webpage.fileType} />
          <span className="m-article-domain">
            <MobileSearchHighlight text={domain} terms={highlightTerms} />
          </span>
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
