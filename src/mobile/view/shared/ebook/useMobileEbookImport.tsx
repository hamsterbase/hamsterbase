import type { EbookId } from '@hamsterbase/domain';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import { BookOpen, Check, CircleAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { EBOOK_FILE_ACCEPT } from '@/base/ebook-reader/ebookImport';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@hamsterbase/base';
import { MOBILE_EBOOKS_PATH, mobileEbookPath } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { IEbookService, type EbookImportItem } from '@/services/ebook/common/ebookService';
import { useEbookBack } from './useEbookBack';
import './mobileEbookImport.css';

function summary(items: readonly EbookImportItem[]) {
  const added = items.filter((item) => item.status === 'done').length;
  const restored = items.filter((item) => item.status === 'restored').length;
  const ignored = items.length - added - restored;
  if (ignored === items.length)
    return localize(items.length === 1 ? 'ebook.duplicate' : 'ebook.allDuplicates');
  return [
    added && localize('ebook.imported', { count: added }),
    restored && localize('ebook.restoredCount', { count: restored }),
    ignored && localize('upload.duplicatesIgnored', { count: ignored }),
  ]
    .filter(Boolean)
    .join(' · ');
}

interface Batch {
  readonly names: string[];
  readonly results: readonly EbookImportItem[];
  readonly error?: string;
}

export function useMobileEbookImport({
  close,
  reveal,
}: {
  close?(): void;
  reveal?(id: EbookId): void;
}) {
  const ebooks = useService(IEbookService);
  const toast = useService(IMobileToastService);
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [batch, setBatch] = useState<Batch>();
  useEbookBack();

  const dismiss = () => {
    setBatch(undefined);
    close?.();
  };
  const showShelf = (results: readonly EbookImportItem[]) => {
    const id = (
      results.find((item) => item.status === 'done' || item.status === 'restored') ??
      results.find((item) => item.ebookId)
    )?.ebookId;
    dismiss();
    if (reveal) {
      if (id) reveal(id);
    } else void navigate(MOBILE_EBOOKS_PATH, { state: { reveal: id } });
  };
  const start = async (files: File[]) => {
    const names = files.map((file) => file.name);
    setBatch({ names, results: [] });
    try {
      const results = await ebooks.importFiles(files, (_, item) => {
        setBatch((current) => current && { ...current, results: [...current.results, item] });
      });
      const failed = results.filter((item) => item.status === 'error').length;
      if (failed) {
        setBatch({ names, results, error: localize('upload.failedCount', { count: failed }) });
        return;
      }
      showShelf(results);
      const id = results.length === 1 && results[0]?.ebookId;
      toast.show({
        message: summary(results),
        variant: 'success',
        action: id
          ? {
              label: localize('ebook.open'),
              run: () => {
                void navigate(mobileEbookPath(id));
              },
            }
          : undefined,
      });
    } catch (error) {
      setBatch((current) => current && { ...current, error: errorMessage(error) });
    }
  };
  const status = {
    done: 'upload.imported',
    restored: 'ebook.restored',
    ignored: 'ebook.duplicate',
    error: 'upload.failed',
  } as const;
  return {
    available: ebooks.available,
    choose: () => input.current?.click(),
    input: (
      <input
        type="file"
        hidden
        multiple
        accept={EBOOK_FILE_ACCEPT}
        ref={input}
        data-testid="mobile-ebook-upload-input"
        aria-label={localize('ebook.import')}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length && !batch) void start(files);
        }}
      />
    ),
    sheet: batch && (
      <Sheet
        open
        data-testid="mobile-ebook-import"
        dismissible={!!batch.error}
        onClose={dismiss}
        closeLabel={localize('common.close')}
        title={
          batch.error
            ? localize('ebook.import')
            : localize('ebook.importProgress', {
                current: Math.min(batch.results.length + 1, batch.names.length),
                total: batch.names.length,
              })
        }
      >
        <div className="m-ebook-import">
          {batch.error && (
            <p role="alert" className="m-field-error">
              {batch.error}
            </p>
          )}
          <ul>
            {batch.names.map((name, index) => {
              const result = batch.results[index];
              const Icon = result?.status === 'error' ? CircleAlert : result ? Check : BookOpen;
              return (
                <li key={index} data-status={result?.status}>
                  <Icon aria-hidden size={18} strokeWidth={1.7} />
                  <span>
                    {name}
                    <small>
                      {result
                        ? (result.error ?? localize(status[result.status]))
                        : !batch.error && index === batch.results.length
                          ? localize('upload.saving')
                          : null}
                    </small>
                  </span>
                </li>
              );
            })}
          </ul>
          {batch.error && (
            <button
              className="m-button is-primary"
              type="button"
              onClick={() => showShelf(batch.results)}
            >
              {localize('ebook.viewShelf')}
            </button>
          )}
        </div>
      </Sheet>
    ),
  };
}
