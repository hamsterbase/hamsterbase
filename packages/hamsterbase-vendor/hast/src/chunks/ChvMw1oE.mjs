import { codeBlockElement } from './CU85co_V.mjs';
import { unmatched, converted } from './DJKkm-t9.mjs';

const rule = {
  handlers: {
    'table.lntable': ({ element }) => {
      const code = element.query('pre.chroma > code[data-lang]');
      if (!code) return unmatched();
      return converted(
        codeBlockElement(code.text(), code.attr('data-lang') || void 0)
      );
    },
  },
};

export { rule };
