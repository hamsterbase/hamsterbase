import './ebookAnnotationLocation.css';

interface Location {
  readonly chapter?: { readonly id: string; readonly title: string };
  readonly pageLabel?: string;
}

export function EbookAnnotationLocation({
  item,
  previous,
}: {
  readonly item: Location;
  readonly previous?: Location;
}) {
  const chapter = item.chapter?.id !== previous?.chapter?.id ? item.chapter?.title : undefined;
  if (!chapter && (!item.pageLabel || item.pageLabel === previous?.pageLabel)) return null;
  return (
    <div className="hb-ebook-annotation-location">
      {chapter && (
        <h3 className="hb-ebook-annotation-chapter" title={chapter}>
          {chapter}
        </h3>
      )}
      {item.pageLabel && <span className="hb-ebook-annotation-meta">{item.pageLabel}</span>}
    </div>
  );
}
