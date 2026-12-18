import {
  HtmlNodeType,
  mathBlockElement,
  mathInlineElement,
} from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

function mathLayout(element) {
  const tag = element.nodeName.toLowerCase();
  if (tag !== 'span' && tag !== 'svg' && tag !== 'path') return void 0;
  const attributes = {};
  for (const key of [
    'class',
    'style',
    'width',
    'height',
    'viewBox',
    'preserveAspectRatio',
    'd',
  ]) {
    const value = element.attr(key);
    if (value !== null) attributes[key] = value;
  }
  return {
    tag,
    attributes,
    content: element.children().flatMap((child) => {
      if (child.nodeType === HtmlNodeType.Text) return [child.text()];
      const node = mathLayout(child);
      return node ? [node] : [];
    }),
  };
}

const rule = {
  handlers: {
    span: ({ element }) => {
      var _a;
      const classes = (element.attr('class') ?? '').split(/\s+/);
      const display = classes.includes('katex-display');
      if (!display && !classes.includes('katex')) return unmatched();
      const latex =
        (_a = element.query('annotation[encoding="application/x-tex"]')) == null
          ? void 0
          : _a.text().trim();
      if (latex)
        return converted(
          display ? mathBlockElement(latex) : mathInlineElement(latex)
        );
      const visual = element.query('.katex-html');
      const layout = visual && mathLayout(visual);
      return layout
        ? converted({
            type: display ? 'MathBlockElement' : 'MathInlineElement',
            layout,
          })
        : unmatched();
    },
  },
};

export { rule };
