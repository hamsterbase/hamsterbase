import { Globe, Link2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { localize } from '@/base/locales/nls';
import { getCurrentLocale } from '@/base/locales/common/locale';
import './bookmarkCard.css';

function bookmarkDomain(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    /* 旧版本允许编辑来源地址为空。 */
    return '';
  }
}

/** 书签阅读页：居中版心展示来源、标题与原链接，操作按钮由各宿主按自身组件规范传入。 */
export function BookmarkCard({
  page,
  actions,
  note,
  error,
}: {
  page: { title: string; url: string; importedAt: number };
  actions: ReactNode;
  note?: string;
  error?: string;
}) {
  const domain = bookmarkDomain(page.url);
  return (
    <article className="hb-bookmark-reader" data-testid="bookmark-reader">
      <div className="hb-bookmark-body">
        <p className="hb-bookmark-meta">
          <Globe aria-hidden size={13} strokeWidth={1.75} />
          {domain && <span className="hb-bookmark-domain">{domain}</span>}
          {domain && <span aria-hidden>·</span>}
          <span>
            {localize('snapshot.addedAtDate', {
              date: new Date(page.importedAt).toLocaleDateString(getCurrentLocale()),
            })}
          </span>
        </p>
        <h1>{page.title}</h1>
        {page.url && (
          <p className="hb-bookmark-url">
            <Link2 aria-hidden size={13} strokeWidth={1.75} />
            <span>{page.url}</span>
          </p>
        )}
        <div className="hb-bookmark-actions">{actions}</div>
        {note && <p className="hb-bookmark-note">{note}</p>}
        {error && (
          <p className="hb-bookmark-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}
