import {
  boldMark,
  blocks,
  paragraphElement,
  videoElement,
  imageElement,
  blockquoteElement,
  textElement,
  linkMark,
  HtmlNodeType,
  breakElement,
} from './8fd3e6c7cc86c9f6.mjs';
import { converted, unmatched } from './88da03cd3e0ef7aa.mjs';
import { permalink, isQuotedPost } from './53e7e83ea769bf2b.mjs';

const _siteText3 = String.fromCodePoint(
  116,
  119,
  105,
  116,
  116,
  101,
  114,
  46,
  99,
  111,
  109
);
const _siteText2 = String.fromCodePoint(84, 119, 101, 101, 116);
const _siteText = String.fromCodePoint(116, 119, 101, 101, 116);
function inline(element, marks = []) {
  return element.children().flatMap((child) => {
    if (child.nodeType === HtmlNodeType.Text)
      return child
        .text()
        .split(/\r\n|\r|\n/)
        .flatMap((line, index) => [
          ...(index ? [breakElement()] : []),
          ...(line ? [textElement(line, marks)] : []),
        ]);
    const node = child;
    const tag = node.nodeName.toLowerCase();
    if (tag === 'br') return [breakElement()];
    if (tag === 'img') {
      const alt = node.attr('alt');
      if (alt) return [textElement(alt, marks)];
      return [];
    }
    return inline(
      node,
      tag === 'a' ? [...marks, linkMark(node.attr('href') ?? void 0)] : marks
    );
  });
}
function postContent(element, pageUrl) {
  const testId = element.attr('data-testid');
  if (testId === _siteText + 'Text') return [paragraphElement(inline(element))];
  if (testId === _siteText2 + '-User-Avatar' || testId === 'User-Name')
    return [];
  if (element.nodeName.toLowerCase() === 'video') {
    const poster = element.attr('poster');
    return [
      videoElement(void 0, {
        ...(poster
          ? {
              poster,
            }
          : {}),
        ...(pageUrl
          ? {
              pageUrl,
            }
          : {}),
      }),
    ];
  }
  if (testId === _siteText + 'Photo') {
    return element.queryAll('img[src]').map((image) =>
      paragraphElement([
        imageElement(image.attr('src'), {
          alt: image.attr('alt') ?? void 0,
        }),
      ])
    );
  }
  if (isQuotedPost(element)) {
    const author = element.query('[data-testid="User-Name"] > div');
    const body = children(element, pageUrl);
    return body.length
      ? [
          blockquoteElement([
            ...(author ? [paragraphElement(inline(author))] : []),
            ...body,
          ]),
        ]
      : [];
  }
  if (testId === 'card.wrapper') {
    const detail = element.query(
      '[data-testid="card.layoutLarge.detail"], [data-testid="card.layoutSmall.detail"]'
    );
    const link = element
      .queryAll('a[href]')
      .find((candidate) => candidate.text().trim());
    if (!link) return [];
    const labels =
      detail == null
        ? void 0
        : detail
            .queryAll('[dir="auto"]')
            .map((item) => item.text().trim())
            .filter(Boolean);
    return [
      paragraphElement([
        textElement(
          (labels == null ? void 0 : labels.length)
            ? labels.join(' \u2014 ')
            : link.text().trim(),
          [linkMark(link.attr('href'))]
        ),
      ]),
    ];
  }
  return children(element, pageUrl);
}
function children(element, pageUrl) {
  return element
    .children()
    .flatMap((child) =>
      child.nodeType === HtmlNodeType.Text ? [] : postContent(child, pageUrl)
    );
}
const rule = {
  handlers: {
    'div.longform-unstyled': (ctx) => converted(...blocks(ctx.children())),
    span: (ctx) => {
      const style = ctx.element.attr('style') ?? '';
      if (
        !ctx.element.attr('data-offset-key') ||
        !/(?:^|;)\s*font-weight\s*:\s*(?:bold|[6-9]00)\s*(?:;|$)/i.test(style)
      )
        return unmatched();
      return converted(
        ...ctx.children(
          ctx.marks.some((mark) => mark.type === 'BoldMark')
            ? ctx.marks
            : [...ctx.marks, boldMark()]
        )
      );
    },
    article: ({ element }) => {
      var _a;
      return element.attr('data-testid') === _siteText
        ? converted(
            ...postContent(
              element,
              (_a = permalink(element, 'https://' + _siteText3)) == null
                ? void 0
                : _a.href
            )
          )
        : unmatched();
    },
  },
};

export { rule };
