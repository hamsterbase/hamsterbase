import {
  boldMark,
  paragraphElement,
  imageElement,
  codeBlockElement,
  blocks,
  videoElement,
  blockquoteElement,
  textElement,
  linkMark,
  HtmlNodeType,
  breakElement,
  referenceCardElement,
} from './8fd3e6c7cc86c9f6.mjs';
import { converted, unmatched, dropped } from './88da03cd3e0ef7aa.mjs';
import {
  permalink,
  isModernPost,
  modernPermalink,
  isQuotedPost,
  modernTextElement,
  modernAttachments,
} from './53e7e83ea769bf2b.mjs';

const _siteText4 = String.fromCodePoint(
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
const _siteText3 = String.fromCodePoint(120, 46, 99, 111, 109);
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
function codeLanguage(element) {
  var _a;
  const tokens = `${
    ((_a = element.query('code')) == null ? void 0 : _a.attr('class')) ?? ''
  } ${element.attr('class') ?? ''}`.split(/\s+/);
  const token = tokens.find((value) => value.startsWith('language-'));
  return (token == null ? void 0 : token.slice('language-'.length)) || void 0;
}
function modernVideoBlock(video, pageUrl) {
  var _a;
  const rawSrc =
    video.attr('src') ??
    ((_a = video.query('source[src]')) == null ? void 0 : _a.attr('src')) ??
    void 0;
  const url = rawSrc && !/^blob:/i.test(rawSrc) ? rawSrc : void 0;
  const poster = video.attr('poster') ?? void 0;
  if (!url && !poster && !pageUrl) return void 0;
  return videoElement(url, {
    ...(poster
      ? {
          poster,
        }
      : {}),
    ...(!url && pageUrl
      ? {
          pageUrl,
        }
      : {}),
  });
}
function modernAttachmentBlocks(attachments, pageUrl) {
  var _a, _b, _c;
  const output = [];
  const items = attachments
    .children()
    .filter((child) => child.nodeType === HtmlNodeType.Element);
  for (const item of items) {
    const nestedPost =
      item.nodeName.toLowerCase() === 'article' ? item : item.query('article');
    if (nestedPost && isModernPost(nestedPost)) {
      const header = nestedPost.query('[data-anchor-to-hovered-child]');
      const authorName =
        (_a =
          header == null
            ? void 0
            : header
                .queryAll('a[href]')
                .find((link) => !!link.text().trim())) == null
          ? void 0
          : _a.text().trim();
      const body = modernPostContent(
        nestedPost,
        ((_b = modernPermalink(nestedPost, 'https://' + _siteText3)) == null
          ? void 0
          : _b.href) ?? pageUrl
      );
      if (body.length) {
        output.push(
          blockquoteElement([
            ...(authorName
              ? [paragraphElement([textElement(authorName, [])])]
              : []),
            ...body,
          ])
        );
      }
      continue;
    }
    const videos = item.queryAll('video');
    if (videos.length) {
      for (const video of videos) {
        const block = modernVideoBlock(video, pageUrl);
        if (block) output.push(block);
      }
      continue;
    }
    const links = item.queryAll('a[href]');
    const primaryLink = links.find((candidate) => {
      const href = candidate.attr('href') ?? '';
      return !!candidate.text().trim() && !/\/photo\/\d+(?:[/?#]|$)/.test(href);
    });
    if (primaryLink) {
      const href = primaryLink.attr('href');
      const title =
        ((_c = primaryLink.query('[dir="auto"]')) == null
          ? void 0
          : _c.text().trim()) || primaryLink.text().trim();
      const provider = links
        .filter((candidate) => candidate.attr('href') === href)
        .map((candidate) => candidate.text().trim())
        .find((text) => !!text && text !== title);
      output.push(
        referenceCardElement(href, {
          title: [textElement(title, [])],
          ...(provider
            ? {
                provider,
              }
            : {}),
        })
      );
      continue;
    }
    for (const image of item.queryAll('img[src]')) {
      output.push(
        paragraphElement([
          imageElement(image.attr('src'), {
            alt: image.attr('alt') ?? void 0,
          }),
        ])
      );
    }
  }
  return output;
}
function modernPostContent(element, pageUrl) {
  const output = [];
  const text = modernTextElement(element);
  if (text) {
    const content = inline(text);
    if (content.length) output.push(paragraphElement(content));
  }
  const attachments = modernAttachments(element);
  if (attachments) {
    output.push(...modernAttachmentBlocks(attachments, pageUrl));
  }
  if (!output.length) {
    for (const video of element.queryAll('video')) {
      const block = modernVideoBlock(video, pageUrl);
      if (block) output.push(block);
    }
  }
  return output;
}
const rule = {
  handlers: {
    'div.longform-unstyled': (ctx) => converted(...blocks(ctx.children())),
    'div.x-article-code': ({ element }) => {
      const pre = element.query('pre');
      return pre
        ? converted(codeBlockElement(pre.text(), codeLanguage(pre)))
        : unmatched();
    },
    'div.whitespace-pre-wrap.letterforms-chirp': ({ element }) => {
      if (
        element.attr('dir') !== 'auto' ||
        element.query('p, h1, h2, h3, h4, h5, h6, pre, table, ul, ol')
      )
        return unmatched();
      const content = inline(element);
      return content.length ? converted(paragraphElement(content)) : dropped();
    },
    a: ({ element }) => {
      if (element.attr('data-article-part') !== 'cover') return unmatched();
      const image = element.query('img[src]');
      return image
        ? converted(
            paragraphElement([
              imageElement(image.attr('src'), {
                alt: image.attr('alt') ?? void 0,
              }),
            ])
          )
        : dropped();
    },
    strong: (ctx) =>
      ctx.marks.some((mark) => mark.type === 'BoldMark')
        ? converted(...ctx.children(ctx.marks))
        : unmatched(),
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
      var _a, _b;
      if (element.attr('data-testid') === _siteText) {
        return converted(
          ...postContent(
            element,
            (_a = permalink(element, 'https://' + _siteText4)) == null
              ? void 0
              : _a.href
          )
        );
      }
      if (
        isModernPost(element) &&
        !element.query('[data-article-part="body"]')
      ) {
        return converted(
          ...modernPostContent(
            element,
            (_b = modernPermalink(element, 'https://' + _siteText3)) == null
              ? void 0
              : _b.href
          )
        );
      }
      return unmatched();
    },
  },
};

export { rule };
