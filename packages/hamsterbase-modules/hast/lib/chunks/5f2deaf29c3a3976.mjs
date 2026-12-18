import {
  listItemElement,
  flowContent,
  isListItemElement,
  tableRowElement,
  admonitionElement,
  blocks,
  blockquoteElement,
  codeMark,
  boldMark,
  headingElement,
  headingContent,
  tableCellElement,
  HtmlNodeType,
  paragraphElement,
  codeBlockElement,
  referenceCardElement,
  textElement,
  listElement,
  tableElement,
} from './8fd3e6c7cc86c9f6.mjs';
import { converted, dropped, unmatched } from './88da03cd3e0ef7aa.mjs';

const _siteText = String.fromCodePoint(121, 117, 113, 117, 101);
const headingLevels = [1, 2, 3, 4, 5, 6];
function admonitionKind(value) {
  switch (value) {
    case 'tip':
    case 'tips':
      return 'tip';
    case 'warning':
      return 'warning';
    case 'danger':
    case 'error':
      return 'danger';
    default:
      return 'info';
  }
}
function documentCard(ctx) {
  var _a;
  const link = ctx.element.query('a[href]');
  const url = link == null ? void 0 : link.attr('href');
  if (!link || !url) return unmatched();
  const inline = (selector) => {
    const element = link.query(selector);
    if (!element) return void 0;
    const content = inlineOf(element);
    return content.length ? content : void 0;
  };
  const provider =
    (_a = link.query('.ne-' + _siteText + '-doc-belong')) == null
      ? void 0
      : _a.text().trim();
  return converted(
    referenceCardElement(url, {
      ...(inline('.ne-' + _siteText + '-doc-title')
        ? {
            title: inline('.ne-' + _siteText + '-doc-title'),
          }
        : {}),
      ...(inline('.ne-' + _siteText + '-doc-desc')
        ? {
            description: inline('.ne-' + _siteText + '-doc-desc'),
          }
        : {}),
      ...(provider
        ? {
            provider,
          }
        : {}),
    })
  );
}
function codeBlock(ctx) {
  const viewer = ctx.element.query('.ne-codeblock') ?? ctx.element;
  const language =
    viewer.attr('data-codeblock-mode') ??
    viewer.attr('data-language') ??
    void 0;
  const lines = viewer
    .queryAll('.cm-line')
    .map((line) => line.text().replace(/\u200b/g, ''));
  const code = (lines.length ? lines.join('\n') : viewer.text())
    .replace(/\u200b/g, '')
    .replace(/^\n+|\s+$/g, '');
  return code ? converted(codeBlockElement(code, language)) : dropped();
}
const rule = {
  handlers: {
    ...Object.fromEntries(
      headingLevels.map((level) => [
        `ne-h${level}`,
        (ctx) =>
          converted(headingElement(level, headingContent(ctx.children()))),
      ])
    ),
    'ne-p': (ctx) => converted(...blocks(ctx.children())),
    'ne-text': (ctx) =>
      converted(
        ...ctx.children(
          ctx.element.attr('ne-bold') === 'true'
            ? [...ctx.marks, boldMark()]
            : ctx.marks
        )
      ),
    'ne-code': (ctx) => converted(...ctx.children([...ctx.marks, codeMark()])),
    'ne-quote': (ctx) => converted(blockquoteElement(blocks(ctx.children()))),
    'ne-alert': (ctx) =>
      converted(
        admonitionElement(
          admonitionKind(ctx.element.attr('ne-alert-type')),
          blocks(ctx.children())
        )
      ),
    'ne-card': (ctx) => {
      const name = ctx.element.attr('data-card-name');
      if (name === 'codeblock') return codeBlock(ctx);
      return name === _siteText ? documentCard(ctx) : unmatched();
    },
    img: (ctx) => {
      const src = ctx.element.attr('src') ?? '';
      if (/^data:image\/svg\+xml[^,]*,[^]*fill-opacity=(?:"|&quot;)0/.test(src))
        return dropped();
      return /--sf-img-\d+/.test(ctx.element.attr('style') ?? '')
        ? dropped()
        : unmatched();
    },
    'table.ne-table': (ctx) => {
      const rows = ctx.element
        .queryAll('tr')
        .map((row) => tableRowElement(row.queryAll('td').map(cellElement)))
        .filter((row) => row.content.length);
      return rows.length ? converted(tableElement(rows)) : unmatched();
    },
    'td.ne-td': (ctx) => converted(cellElement(ctx.element)),
    'ne-uli': (ctx) => {
      const children = ctx
        .children()
        .filter((node) => !(node.type === 'TextElement' && !node.value.trim()));
      return children.every(isListItemElement)
        ? converted(listElement(children))
        : unmatched();
    },
    'ne-uli-i': () => dropped(),
    'ne-uli-c': (ctx) =>
      converted(listItemElement(flowContent(ctx.children()))),
  },
};
function cellElement(cell) {
  return tableCellElement(
    cell
      .queryAll('.ne-td-content')
      .flatMap((content) =>
        content
          .children()
          .flatMap((child) =>
            child.nodeType === HtmlNodeType.Text
              ? child.text().trim()
                ? [paragraphElement(inlineOf(child))]
                : []
              : blocks([paragraphElement(inlineOf(child))])
          )
      )
  );
}
function inlineOf(node, marks = []) {
  if (node.nodeType === HtmlNodeType.Text)
    return node.text() ? [textElement(node.text(), marks)] : [];
  const element = node;
  const name = element.nodeName.toLowerCase();
  if (name === 'br') return [];
  const next =
    name === 'ne-code'
      ? [...marks, codeMark()]
      : element.attr('ne-bold') === 'true'
      ? [...marks, boldMark()]
      : marks;
  return element.children().flatMap((child) => inlineOf(child, next));
}

export { rule };
