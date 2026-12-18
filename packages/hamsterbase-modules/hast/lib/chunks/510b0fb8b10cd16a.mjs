import { codeBlockElement } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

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
