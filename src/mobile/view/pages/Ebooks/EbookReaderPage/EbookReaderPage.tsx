import type { EbookCatalogEntry } from '@hamsterbase/domain';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { MOBILE_EBOOKS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { IEbookService } from '@/services/ebook/common/ebookService';
import { MobileEbookReader } from './components/MobileEbookReader/MobileEbookReader';
import './ebookReaderPage.css';

export function EbookReaderPage() {
  const { ebookId } = useParams();
  const ebooks = useService(IEbookService);
  const toast = useService(IMobileToastService);
  const navigate = useNavigate();
  useWatchEvent(ebooks.onDidChange);
  const { phase, items, error } = ebooks.getState();
  // 删除后书目立即消失，退出动画期间仍显示这本书，避免闪出「找不到」。
  const [removed, setRemoved] = useState<EbookCatalogEntry>();
  const entry = items.find((book) => book.id === ebookId) ?? removed;
  const [retry, setRetry] = useState(0);
  const remove = (book: EbookCatalogEntry) => {
    setRemoved(book);
    const state = window.history.state as { idx?: unknown } | null;
    if (typeof state?.idx === 'number' && state.idx > 0) void navigate(-1);
    else void navigate(MOBILE_EBOOKS_PATH, { replace: true });
    ebooks.deleteEbook(book.id).then(
      (undo) =>
        toast.show({
          message: localize('ebook.deleted'),
          action: { label: localize('common.undo'), run: undo },
        }),
      (cause) => toast.show({ message: errorMessage(cause), variant: 'error' }),
    );
  };
  if (entry)
    return (
      <MobileEbookReader
        key={entry.id + retry}
        entry={entry}
        retry={() => setRetry((value) => value + 1)}
        remove={() => remove(entry)}
      />
    );
  const loading = phase === 'loading' && ebooks.available;
  return (
    <main className="m-page has-empty">
      <MobileTopBar backTo={MOBILE_EBOOKS_PATH} title={localize('ebook.title')} />
      <MobileEmptyState
        title={loading ? localize('ebook.loading') : (error ?? localize('ebook.error.missing'))}
        action={
          phase === 'error' && (
            <button
              className="m-button"
              type="button"
              onClick={() => void ebooks.sync().catch(() => undefined)}
            >
              {localize('common.retry')}
            </button>
          )
        }
      />
    </main>
  );
}
