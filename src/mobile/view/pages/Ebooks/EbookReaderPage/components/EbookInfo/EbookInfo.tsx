import type { EbookCatalogEntry } from '@hamsterbase/domain';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import { Check } from 'lucide-react';
import { useId, useState, type Ref } from 'react';
import { ebookInfoFields, ebookPlainDescription } from '@/base/ebook-reader/ebookLabels';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { EbookCover } from '@/base/react/EbookCover/EbookCover';
import { EbookInfoList } from '@/base/react/EbookInfoList/EbookInfoList';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@hamsterbase/base';
import { formatBytes } from '@/base/utils/formatBytes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import type { EbookReaderState } from '@/services/ebook/common/EbookReaderSession';
import { IEbookService } from '@/services/ebook/common/ebookService';
import '@/mobile/view/shared/styles/mobileAnnotationEditor.css';

export function EbookInfo({
  entry,
  editorRef,
  state,
  close,
}: {
  entry: EbookCatalogEntry;
  editorRef: Ref<HTMLDivElement>;
  state: EbookReaderState;
  close(): void;
}) {
  const ebooks = useService(IEbookService);
  const toast = useService(IMobileToastService);
  const formId = useId();
  const [title, setTitle] = useState(entry.title);
  const [saving, setSaving] = useState(false);
  const locale = getCurrentLocale();
  const metadata = state.opened?.metadata;
  const fields = ebookInfoFields(
    { ...metadata, ...entry, pages: state.page?.total },
    locale,
    (size) => formatBytes(size, locale),
  );
  const changed = title.trim() !== entry.title;
  const save = async () => {
    setSaving(true);
    try {
      await ebooks.updateTitle(title, entry.id);
      close();
    } catch (error) {
      setSaving(false);
      toast.show({ message: errorMessage(error), variant: 'error' });
    }
  };
  return (
    <Sheet
      open
      title={localize('ebook.info')}
      closeLabel={localize('common.close')}
      onClose={close}
      dismissible={!saving}
      panelClassName="m-book-info"
      action={
        changed && (
          <button
            type="submit"
            form={formId}
            className="m-annotation-save-btn"
            disabled={!title.trim() || saving}
            aria-label={localize('common.save')}
          >
            <Check aria-hidden size={18} />
          </button>
        )
      }
    >
      <EbookInfoList
        header={
          <div ref={editorRef} className="m-book-title">
            <EbookCover
              width={56}
              url={ebooks.coverUrl(entry)}
              title={entry.title}
              seed={entry.id}
            />
            <form
              id={formId}
              className="m-input-box"
              onSubmit={(event) => {
                event.preventDefault();
                if (changed && title.trim() && !saving) void save();
              }}
            >
              <input
                className="m-input"
                value={title}
                disabled={saving}
                enterKeyHint="done"
                aria-label={localize('ebook.infoTitle')}
                onChange={(event) => setTitle(event.target.value)}
              />
            </form>
          </div>
        }
        rows={fields.filter((field) => field.key !== 'title')}
        description={ebookPlainDescription(metadata?.description)}
      />
    </Sheet>
  );
}
