import { blockquoteElement, blocks } from './BIiLxZOI.mjs';
import { unmatched, converted } from './DJKkm-t9.mjs';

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
