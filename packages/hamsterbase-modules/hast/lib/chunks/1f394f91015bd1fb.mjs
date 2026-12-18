import { textElement, linkMark } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    a: (ctx) => {
      const href = ctx.element.attr('href');
      if (!href || ctx.element.text().trim() || !ctx.element.query('img'))
        return unmatched();
      const nodes = ctx
        .children()
        .filter((node) => node.type !== 'TextElement' || node.value.trim());
      if (!nodes.length || !nodes.every((node) => node.type === 'ImageElement'))
        return unmatched();
      const label = /\.(?:png|jpe?g|webp|gif|svg)(?:[?#]|$)/i.test(href)
        ? '\u539F\u56FE'
        : '\u76F8\u5173\u94FE\u63A5';
      return converted(
        ...nodes,
        textElement(label, [...ctx.marks, linkMark(href)])
      );
    },
  },
};

export { rule };
