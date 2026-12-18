import type { ReadingPositionAdapter } from '@hamsterbase-modules/reading-position';

export const translationReadingPosition: ReadingPositionAdapter = {
  sourceOf(hit) {
    if (hit.localName !== 'hb-translation' || !hit.hasAttribute('data-hb-translation'))
      return undefined;
    const source = hit.previousElementSibling;
    return source?.hasAttribute('data-hb-source') ? source : undefined;
  },
  displayedOf(source) {
    if (
      !source.hasAttribute('data-hb-source') ||
      source.hasAttribute('data-hb-expanded') ||
      source.ownerDocument.documentElement.dataset.hbTranslateMode !== 'translated-only'
    )
      return undefined;
    const host = source.nextElementSibling;
    return host?.matches('hb-translation[data-hb-translation][data-status="ready"]')
      ? host
      : undefined;
  },
};
