import type { BookImageSelection } from '@hamsterbase-modules/ebook';
import { Minus, Plus, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { localize } from '@/base/locales/nls';

export function EbookImage({ image, close }: { image: BookImageSelection; close(): void }) {
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const attach = useCallback(
    (dialog: HTMLDialogElement | null) => {
      if (!dialog) return;
      dialog.showModal();
      const element = dialog.querySelector('img')!;
      let url: string | undefined;
      void image.getBlob().then(
        (blob) => {
          if (!dialog.open) return;
          url = URL.createObjectURL(blob);
          element.src = url;
        },
        () => setFailed(true),
      );
      return () => {
        dialog.close();
        if (url) URL.revokeObjectURL(url);
      };
    },
    [image],
  );
  return (
    <dialog
      ref={attach}
      className="m-book-image"
      aria-label={localize('ebook.imagePreview')}
      onCancel={close}
    >
      <div className="m-book-image-tools">
        <button
          className="m-icon-button"
          type="button"
          disabled={zoom <= 1}
          aria-label={localize('ebook.zoomOut')}
          onClick={() => setZoom(zoom - 0.5)}
        >
          <Minus size={20} />
        </button>
        <button
          type="button"
          className="m-icon-button"
          aria-label={localize('ebook.zoomReset')}
          onClick={() => setZoom(1)}
        >
          {zoom * 100}%
        </button>
        <button
          className="m-icon-button"
          type="button"
          disabled={zoom >= 4}
          aria-label={localize('ebook.zoomIn')}
          onClick={() => setZoom(zoom + 0.5)}
        >
          <Plus size={20} />
        </button>
        <button
          type="button"
          className="m-icon-button"
          aria-label={localize('common.close')}
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div className="m-book-image-scroll" onClick={close}>
        {failed && <span role="alert">{localize('ebook.imageLoadFailed')}</span>}
        <img
          alt={image.alt}
          style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}
          onError={() => setFailed(true)}
        />
      </div>
    </dialog>
  );
}
