import type { ReaderLocation } from '@hamsterbase-modules/ebook';
import { localize } from '@/base/locales/nls';

export function pageNumberText(page?: ReaderLocation['page']) {
  if (page?.current)
    return (
      page.current + (page.total ? '/' + page.total : page.status === 'calculating' ? '/…' : '')
    );
}

export function pageProgressText(page?: ReaderLocation['page'], ratio?: number) {
  if (page?.status !== 'failed') return localize('ebook.paginating');
  return ratio === undefined ? localize('ebook.pageUnavailable') : Math.round(ratio * 100) + '%';
}

export function renderPageMargin(
  layer: HTMLElement,
  chapter: string | undefined,
  number: string,
  floating: boolean,
  renderStatus: (slot: HTMLElement) => void,
) {
  const label = (name: string, text: string, testId: string) => {
    const span = layer.ownerDocument.createElement('span');
    span.className = name + (floating ? ' is-floating' : '');
    span.dataset.testid = testId;
    span.textContent = text;
    return span;
  };
  const page = label('m-book-page-number', number, 'mobile-ebook-page-label');
  const device = label('m-book-device', '', 'mobile-ebook-device');
  renderStatus(device);
  layer.replaceChildren(device, page);
  if (chapter) layer.prepend(label('m-book-chapter', chapter, 'mobile-ebook-chapter'));
}
