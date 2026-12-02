import { codeBlockElement, HtmlNodeType } from './BIiLxZOI.mjs';
import { unmatched, converted } from './DJKkm-t9.mjs';

function codeText(element) {
  return element
    .children()
    .map((child) => {
      if (child.nodeType === HtmlNodeType.Text) return child.text();
      const node = child;
      return node.nodeName.toLowerCase() === 'br' ? '\n' : codeText(node);
    })
    .join('');
}
const rule = {
  handlers: {
    figure: ({ element }) => {
      const classes = (element.attr('class') ?? '').split(/\s+/);
      const code = element.query('td.code pre');
      if (!classes.includes('highlight') || !code) return unmatched();
      const language = classes.find((value) => value && value !== 'highlight');
      return converted(
        codeBlockElement(
          codeText(code),
          language === 'plain' ? void 0 : language
        )
      );
    },
  },
};

export { rule };
