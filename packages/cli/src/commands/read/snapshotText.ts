import type { StoredSnapshot } from '@hamsterbase/domain';
import { convert } from 'html-to-text';
import { snapshotHtml } from '../../snapshotHtml';
export function snapshotText(snapshot: StoredSnapshot): string {
  const { html } = snapshotHtml(snapshot.bytes, snapshot.format);
  return convert(html, {
    wordwrap: false,
    limits: { maxInputLength: Infinity },
    selectors: [
      { selector: 'img', format: 'skip' },
      { selector: '[hidden]', format: 'skip' },
      { selector: 'a', options: { ignoreHref: true } },
    ],
  });
}
