import type { ReactNode } from 'react';
import { localize } from '@/base/locales/nls';
import './ebookInfoList.css';

export interface EbookInfoRow {
  readonly key: string;
  readonly label: string;
  readonly value: ReactNode;
}

/** 书籍信息：与网页信息相同的分区排版，依次为标题摘要、简介与字段列表。 */
export function EbookInfoList({
  header,
  rows,
  description,
}: {
  readonly header?: ReactNode;
  readonly rows: readonly EbookInfoRow[];
  readonly description?: string;
}) {
  return (
    <div className="hb-ebook-info-panel" data-testid="ebook-info">
      {header ? <div className="hb-ebook-info-header">{header}</div> : null}
      {description ? (
        <section className="hb-ebook-info-section">
          <h3 className="hb-tag-section-title">{localize('ebook.description')}</h3>
          <p className="hb-ebook-info-description" aria-label={localize('ebook.description')}>
            {description}
          </p>
        </section>
      ) : null}
      {rows.length > 0 ? (
        <section className="hb-ebook-info-section">
          <h3 className="hb-tag-section-title">{localize('ebook.infoDetails')}</h3>
          <dl className="hb-ebook-info">
            {rows.map((row) => (
              <div key={row.key} className="hb-ebook-info-row">
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}
