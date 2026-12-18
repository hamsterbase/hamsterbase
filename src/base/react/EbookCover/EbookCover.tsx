import './ebookCover.css';

export function EbookCover({
  url,
  title,
  width,
}: {
  readonly url?: string;
  readonly title: string;
  readonly width: number;
}) {
  return (
    <span
      className="hb-ebook-cover"
      style={{ width, height: Math.round(width * 1.5), fontSize: width / 4.5 }}
      aria-hidden
    >
      {url ? (
        <img src={url} alt="" draggable={false} decoding="async" />
      ) : (
        <span className="hb-ebook-cover-placeholder">
          <span className="hb-ebook-cover-title">{title}</span>
        </span>
      )}
    </span>
  );
}
