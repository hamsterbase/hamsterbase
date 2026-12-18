import { dropped, converted, unmatched } from './88da03cd3e0ef7aa.mjs';
import {
  tableCellElement,
  blocks,
  boldMark,
  tableElement,
  listItemElement,
  flowContent,
  isListItemElement,
  videoElement,
  imageElement,
  codeBlockElement,
  blockquoteElement,
  linkMark,
  codeMark,
  headingElement,
  headingContent,
  breakElement,
  tableRowElement,
  listElement,
} from './8fd3e6c7cc86c9f6.mjs';

function codeLanguage(element) {
  var _a;
  const tokens = `${
    ((_a = element.query('code')) == null ? void 0 : _a.attr('class')) ?? ''
  } ${element.attr('class') ?? ''}`.split(/\s+/);
  const token = tokens.find((value) => value.startsWith('language-'));
  return (token == null ? void 0 : token.slice('language-'.length)) || void 0;
}
const rule = {
  handlers: {
    ...Object.fromEntries(
      [1, 2, 3, 4, 5, 6].map((level) => [
        `h${level}`,
        (ctx) =>
          converted(headingElement(level, headingContent(ctx.children()))),
      ])
    ),
    p: (ctx) => converted(...blocks(ctx.children())),
    div: () => unmatched(),
    code: (ctx) => converted(...ctx.children([...ctx.marks, codeMark()])),
    strong: (ctx) => converted(...ctx.children([...ctx.marks, boldMark()])),
    b: (ctx) => converted(...ctx.children([...ctx.marks, boldMark()])),
    a: (ctx) =>
      converted(
        ...ctx.children([
          ...ctx.marks,
          linkMark(ctx.element.attr('href') ?? void 0),
        ])
      ),
    blockquote: (ctx) => converted(blockquoteElement(blocks(ctx.children()))),
    pre: (ctx) =>
      converted(
        codeBlockElement(ctx.element.text(), codeLanguage(ctx.element))
      ),
    img: (ctx) => {
      const src = ctx.element.attr('src');
      return src
        ? converted(
            imageElement(src, {
              alt: ctx.element.attr('alt') ?? void 0,
              title: ctx.element.attr('title') ?? void 0,
            })
          )
        : dropped();
    },
    video: (ctx) => {
      var _a;
      const url =
        ctx.element.attr('src') ??
        ((_a = ctx.element.query('source[src]')) == null
          ? void 0
          : _a.attr('src')) ??
        void 0;
      const poster = ctx.element.attr('poster') ?? void 0;
      if (!url && !poster) return unmatched();
      return converted(
        videoElement(url, {
          poster,
          title: ctx.element.attr('title') ?? void 0,
        })
      );
    },
    ul: (ctx) => {
      const children = ctx
        .children()
        .filter(
          (child) => !(child.type === 'TextElement' && !child.value.trim())
        );
      return children.every(isListItemElement)
        ? converted(listElement(children, false))
        : unmatched();
    },
    ol: (ctx) => {
      const children = ctx
        .children()
        .filter(
          (child) => !(child.type === 'TextElement' && !child.value.trim())
        );
      return children.every(isListItemElement)
        ? converted(listElement(children, true))
        : unmatched();
    },
    li: (ctx) => converted(listItemElement(flowContent(ctx.children()))),
    table: (ctx) => {
      const children = ctx.children();
      const rows = children.filter((node) => node.type === 'TableRowElement');
      const caption = children.filter(
        (node) => node.type !== 'TableRowElement'
      );
      return converted(...blocks(caption), tableElement(rows));
    },
    tr: (ctx) => {
      const cells = ctx
        .children()
        .filter((node) => !(node.type === 'TextElement' && !node.value.trim()));
      return cells.every((cell) => cell.type === 'TableCellElement')
        ? converted(tableRowElement(cells))
        : unmatched();
    },
    th: (ctx) =>
      converted(
        tableCellElement(blocks(ctx.children([...ctx.marks, boldMark()])))
      ),
    td: (ctx) => converted(tableCellElement(blocks(ctx.children()))),
    br: () => converted(breakElement()),
    script: () => dropped(),
    style: () => dropped(),
  },
};

export { rule };
