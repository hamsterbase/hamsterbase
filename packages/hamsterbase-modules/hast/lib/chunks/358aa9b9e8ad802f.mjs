import { blockquoteElement, blocks } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    table: ({ element, children }) => {
      const rows = element.queryAll(':scope > tbody > tr, :scope > tr');
      if (rows.length !== 1) return unmatched();
      const cells = rows[0].queryAll(':scope > td, :scope > th');
      if (
        cells.length !== 1 ||
        !(cells[0].attr('class') ?? '').split(/\s+/).includes('vb_postbit')
      )
        return unmatched();
      return converted(blockquoteElement(blocks(children())));
    },
  },
};

export { rule };
