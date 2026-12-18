import { HtmlNodeType, codeBlockElement } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    pre: ({ element }) => {
      var _a;
      const nodes = element
        .children()
        .filter(
          (node) => node.nodeType === HtmlNodeType.Element || node.text().trim()
        );
      if (nodes.length !== 1 || nodes[0].nodeType !== HtmlNodeType.Element)
        return unmatched();
      const code = nodes[0];
      const classes = (code.attr('class') ?? '').split(/\s+/);
      if (code.nodeName.toLowerCase() !== 'code' || !classes.includes('hljs'))
        return unmatched();
      if (
        code
          .queryAll('*')
          .some((child) => child.nodeName.toLowerCase() !== 'span')
      )
        return unmatched();
      const language =
        ((_a = classes.find((value) => value.startsWith('language-'))) == null
          ? void 0
          : _a.slice(9)) || void 0;
      return converted(codeBlockElement(code.text(), language));
    },
  },
};

export { rule };
