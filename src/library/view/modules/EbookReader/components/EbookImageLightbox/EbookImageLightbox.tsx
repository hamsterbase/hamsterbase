import type { BookImageSelection } from '@hamsterbase-modules/ebook';
import { Spinner } from '@hamsterbase-modules/ui';
import { Download, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { localize } from '@/base/locales/nls';

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const SCALE_STEP = 0.25;

function clampScale(scale: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(scale * 100) / 100));
}

function extensionForMime(mime: string) {
  if (mime.includes('svg')) return 'svg';
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('avif')) return 'avif';
  return 'jpg';
}

/** 电子书正文图片灯箱：支持缩放、重置与保存原图。 */
export function EbookImageLightbox({
  image,
  onClose,
}: {
  readonly image: BookImageSelection;
  readonly onClose: () => void;
}) {
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [scale, setScale] = useState(1);

  const attachDialog = useCallback(
    (dialog: HTMLDivElement | null) => {
      if (!dialog) return;
      const previous = dialog.ownerDocument.activeElement;
      dialog.focus({ preventScroll: true });
      let active = true;
      let objectUrl: string | undefined;
      setUrl(undefined);
      setFailed(false);
      setScale(1);
      void image.getBlob().then(
        (blob) => {
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        },
        () => {
          if (active) setFailed(true);
        },
      );
      return () => {
        active = false;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        if (previous instanceof HTMLElement && dialog.contains(dialog.ownerDocument.activeElement))
          previous.focus({ preventScroll: true });
      };
    },
    [image],
  );

  const download = async () => {
    try {
      const blob = await image.getBlob();
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = `ebook-image.${extensionForMime(blob.type)}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      // 忽略单次保存失败
    }
  };

  const buttonClass =
    'inline-flex size-8 cursor-pointer items-center justify-center rounded-full border-0 bg-white/12 text-white transition-colors hover:bg-white/22 disabled:cursor-not-allowed disabled:opacity-40';

  return createPortal(
    <div
      ref={attachDialog}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={image.alt || localize('ebook.imagePreview')}
      data-testid="ebook-image-lightbox"
      className="fixed inset-0 z-50 flex flex-col bg-black/82 text-white backdrop-blur-[2px]"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
        else if (event.key === '+' || event.key === '=')
          setScale((current) => clampScale(current + SCALE_STEP));
        else if (event.key === '-') setScale((current) => clampScale(current - SCALE_STEP));
        else if (event.key === '0') setScale(1);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onWheel={(event) => {
        if (!url) return;
        event.preventDefault();
        const delta = event.deltaY < 0 ? SCALE_STEP : -SCALE_STEP;
        setScale((current) => clampScale(current + delta));
      }}
    >
      <div
        className="flex shrink-0 items-center justify-end gap-1.5 px-4 py-3"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className={buttonClass}
          disabled={scale <= MIN_SCALE}
          aria-label={localize('ebook.zoomOut')}
          title={localize('ebook.zoomOut')}
          onClick={() => setScale((current) => clampScale(current - SCALE_STEP))}
        >
          <ZoomOut aria-hidden size={16} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="h-8 min-w-[52px] cursor-pointer rounded-full border-0 bg-white/12 px-2.5 font-ui text-label font-medium text-white tabular-nums transition-colors hover:bg-white/22"
          aria-label={localize('ebook.zoomReset')}
          title={localize('ebook.zoomReset')}
          onClick={() => setScale(1)}
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={scale >= MAX_SCALE}
          aria-label={localize('ebook.zoomIn')}
          title={localize('ebook.zoomIn')}
          onClick={() => setScale((current) => clampScale(current + SCALE_STEP))}
        >
          <ZoomIn aria-hidden size={16} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!url}
          aria-label={localize('ebook.saveImage')}
          title={localize('ebook.saveImage')}
          onClick={() => void download()}
        >
          <Download aria-hidden size={16} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className={buttonClass}
          aria-label={localize('common.close')}
          title={localize('common.close')}
          onClick={onClose}
        >
          <X aria-hidden size={17} strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto px-6 pb-6">
        {failed ? (
          <span className="font-ui text-sm text-white/75">{localize('ebook.imageLoadFailed')}</span>
        ) : url ? (
          <img
            src={url}
            alt={image.alt}
            draggable={false}
            className="max-h-full max-w-full rounded bg-white object-contain shadow-2xl transition-transform duration-150"
            style={
              scale === 1
                ? undefined
                : { transform: `scale(${scale})`, transformOrigin: 'center center' }
            }
            onClick={(event) => {
              event.stopPropagation();
              setScale((current) => (current === 1 ? 2 : 1));
            }}
          />
        ) : (
          <Spinner className="size-7 text-white" strokeWidth={1.5} />
        )}
      </div>

      {image.alt ? (
        <p
          className="mx-auto mb-4 max-w-[min(640px,calc(100vw-48px))] truncate rounded-full bg-black/50 px-3.5 py-1 font-ui text-label text-white/85"
          onClick={(event) => event.stopPropagation()}
        >
          {image.alt}
        </p>
      ) : null}
    </div>,
    document.body,
  );
}
