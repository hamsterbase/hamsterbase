import { HtmlNodeType } from './8fd3e6c7cc86c9f6.mjs';
import {
  postId,
  ancestorCount,
  ancestorsWithin,
  permalink,
  ownPostElements,
  isModernPost,
  modernPermalink,
  ownModernPostElements,
  modernTextElement,
  modernAttachments,
} from './53e7e83ea769bf2b.mjs';

const _siteText3 = String.fromCodePoint(116, 119, 101, 101, 116);
const _siteText2 = String.fromCodePoint(116, 119, 105, 116, 116, 101, 114);
const _siteText = String.fromCodePoint(84, 119, 101, 101, 116);
function extractImageUrl(image, root) {
  var _a, _b, _c;
  if (!image) return void 0;
  const style = image.attr('style') ?? '';
  const background =
    (_a = /(?:^|;)\s*background-image\s*:\s*url\(\s*(['"]?)(.*?)\1\s*\)/i.exec(
      style
    )) == null
      ? void 0
      : _a[2];
  if (background) return background;
  const variable =
    (_b = /(?:^|;)\s*background-image\s*:\s*var\(\s*(--sf-img-\d+)\s*\)/i.exec(
      style
    )) == null
      ? void 0
      : _b[1];
  if (variable) {
    const declaration = new RegExp(
      `${variable}\\s*:\\s*url\\(\\s*(['"]?)(.*?)\\1\\s*\\)`,
      'i'
    );
    for (const sheet of root.queryAll('style')) {
      const value =
        (_c = declaration.exec(sheet.text())) == null ? void 0 : _c[2];
      if (value) return value;
    }
  }
  const src = image.attr('src') ?? void 0;
  return variable &&
    (src == null ? void 0 : src.startsWith('data:image/svg+xml'))
    ? void 0
    : src;
}
function avatarUrl(element, root) {
  const image = ownPostElements(
    element,
    '[data-testid="' + _siteText + '-User-Avatar"] img'
  )[0];
  return extractImageUrl(image, root);
}
function author(element, url, root) {
  const profile = ownPostElements(
    element,
    '[data-testid="User-Name"] a[href]'
  )[0];
  const name = profile == null ? void 0 : profile.text().trim();
  const avatar = avatarUrl(element, root);
  return name && profile
    ? {
        name,
        url: new URL(profile.attr('href'), url).href,
        ...(avatar
          ? {
              avatarUrl: avatar,
            }
          : {}),
      }
    : void 0;
}
function insideArticleText(element) {
  let parent = element.parent();
  while (parent) {
    if (parent.attr('data-testid') === _siteText2 + 'ArticleRichTextView')
      return true;
    parent = parent.parent();
  }
  return false;
}
function hasClass(element, name) {
  return (element.attr('class') ?? '').split(/\s+/).includes(name);
}
function modernAuthor(element, url, root) {
  const header = ownModernPostElements(
    element,
    '[data-anchor-to-hovered-child]'
  )[0];
  if (!header) return void 0;
  const profile = header
    .queryAll('a[href]')
    .find((link) => !!link.text().trim());
  const name = profile == null ? void 0 : profile.text().trim();
  const avatar = extractImageUrl(
    header.query('.x-avatar img') ?? header.query('img') ?? void 0,
    root
  );
  return name && profile
    ? {
        name,
        url: new URL(profile.attr('href'), url).href,
        ...(avatar
          ? {
              avatarUrl: avatar,
            }
          : {}),
      }
    : void 0;
}
function listItemIndex(element) {
  for (let parent = element.parent(); parent; parent = parent.parent()) {
    if (parent.nodeName.toLowerCase() === 'li') {
      return parent.attr('data-index') ?? void 0;
    }
  }
  return void 0;
}
function publishedMetaTime(root) {
  var _a, _b;
  return (
    ((_b =
      (_a = root.query('meta[property="article:published_time"]')) == null
        ? void 0
        : _a.attr('content')) == null
      ? void 0
      : _b.trim()) || void 0
  );
}
function extractModernArticleHtml(primary) {
  const cloned = primary.clone();
  const isLeadText = (node) =>
    node.nodeName.toLowerCase() === 'div' &&
    node.attr('dir') === 'auto' &&
    hasClass(node, 'whitespace-pre-wrap') &&
    hasClass(node, 'letterforms-chirp') &&
    (!!node.text().trim() || !!node.query('img'));
  const prune = (node) => {
    const part = node.attr('data-article-part');
    if (part === 'cover' || part === 'body' || isLeadText(node)) return true;
    const tag = node.nodeName.toLowerCase();
    const id = node.attr('id') ?? '';
    if (
      tag === 'section' ||
      tag === 'form' ||
      node.attr('data-composer') !== null ||
      node.attr('role') === 'group' ||
      id.endsWith('-attachments') ||
      part === 'title' ||
      part === 'byline'
    ) {
      node.remove();
      return false;
    }
    let kept = false;
    for (const child of node.children()) {
      if (child.nodeType !== HtmlNodeType.Element) continue;
      if (prune(child)) kept = true;
    }
    if (!kept) node.remove();
    return kept;
  };
  if (!prune(cloned)) return void 0;
  let current = cloned;
  while (current.nodeName.toLowerCase() === 'article') {
    const elements = current
      .children()
      .filter((child) => child.nodeType === HtmlNodeType.Element);
    if (elements.length !== 1) break;
    current = elements[0];
  }
  return current;
}
function parseModern(content, url, id, utils) {
  var _a, _b, _c, _d;
  const main = content.query('main');
  if (!main) return null;
  const mainDepth = ancestorCount(main);
  const candidates = main
    .queryAll('article')
    .filter(
      (element) =>
        isModernPost(element) &&
        !ancestorsWithin(element, mainDepth).some(
          (ancestor) => ancestor.nodeName.toLowerCase() === 'article'
        )
    )
    .map((element) => ({
      element,
      link: modernPermalink(element, url),
    }));
  const selected = candidates.findIndex(
    ({ link }) => (link == null ? void 0 : link.id) === id
  );
  if (selected < 0) return null;
  const root = content.parent() ?? content;
  const primary = candidates[selected];
  const primaryListIndex = listItemIndex(primary.element);
  const articleTitle =
    (_a = ownModernPostElements(
      primary.element,
      '[data-article-part="title"]'
    )[0]) == null
      ? void 0
      : _a.text().trim();
  const articleBody = ownModernPostElements(
    primary.element,
    '[data-article-part="body"]'
  )[0];
  const hasArticlePart =
    !!articleTitle ||
    !!articleBody ||
    !!ownModernPostElements(primary.element, '[data-article-part="cover"]')[0];
  const hasArticleText =
    !!articleBody &&
    (!!articleBody.text().trim() ||
      !!articleBody.query('img, video, audio, iframe'));
  if (hasArticlePart && !hasArticleText && !modernTextElement(primary.element))
    return null;
  const articleHtml = hasArticleText
    ? extractModernArticleHtml(primary.element)
    : void 0;
  const hasArticle = !!(articleHtml && articleTitle);
  const primaryTime =
    publishedMetaTime(root) ??
    ((_b = primary.link) == null ? void 0 : _b.timeString);
  const posts = [];
  const seen = new Set(hasArticle ? [id] : []);
  let lastReplyGroup;
  for (const { element, link } of candidates.slice(
    selected + (hasArticle ? 1 : 0)
  )) {
    if (!link || seen.has(link.id)) continue;
    const isPrimaryArticleFallback = link.id === id && !!articleHtml;
    if (
      !isPrimaryArticleFallback &&
      !modernTextElement(element) &&
      !modernAttachments(element) &&
      !element.query('video')
    )
      continue;
    seen.add(link.id);
    const profile = modernAuthor(element, url, root);
    const timeString = link.id === id ? primaryTime : link.timeString;
    const item = {
      pageUrl: link.href,
      ...(profile
        ? {
            author: profile,
          }
        : {}),
      date: utils.parseTime(timeString),
      content: {
        html: isPrimaryArticleFallback ? articleHtml : element,
      },
    };
    const itemListIndex = listItemIndex(element);
    if (
      link.id !== id &&
      itemListIndex !== void 0 &&
      itemListIndex !== primaryListIndex &&
      (lastReplyGroup == null ? void 0 : lastReplyGroup.listIndex) ===
        itemListIndex
    ) {
      lastReplyGroup.post.children = [
        ...(lastReplyGroup.post.children ?? []),
        item,
      ];
    } else {
      posts.push(item);
      lastReplyGroup =
        link.id !== id &&
        itemListIndex !== void 0 &&
        itemListIndex !== primaryListIndex
          ? {
              listIndex: itemListIndex,
              post: item,
            }
          : void 0;
    }
  }
  if (articleHtml && articleTitle) {
    const profile = modernAuthor(primary.element, url, root);
    return {
      article: {
        pageUrl: url,
        title: articleTitle,
        ...(profile
          ? {
              author: profile,
            }
          : {}),
        date: utils.parseTime(primaryTime),
        content: {
          html: articleHtml,
        },
      },
      ...(posts.length
        ? {
            discussion: {
              pageUrl: url,
              posts,
            },
          }
        : {}),
    };
  }
  if (
    ((_c = posts[0]) == null ? void 0 : _c.pageUrl) !==
    ((_d = primary.link) == null ? void 0 : _d.href)
  )
    return null;
  return {
    discussion: {
      pageUrl: url,
      posts,
    },
  };
}
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d;
    const id = postId(url);
    if (!id) return null;
    const column = content.query('[data-testid="primaryColumn"]');
    if (!column) return parseModern(content, url, id, utils);
    const columnDepth = ancestorCount(column);
    const candidates = column
      .queryAll('article[data-testid="' + _siteText3 + '"]')
      .filter(
        (element) =>
          !ancestorsWithin(element, columnDepth).some(
            (ancestor) =>
              ancestor.nodeName.toLowerCase() === 'article' &&
              ancestor.attr('data-testid') === _siteText3
          ) && !element.query('[data-testid="promotedIndicator"]')
      )
      .map((element) => ({
        element,
        link: permalink(element, url),
      }));
    const selected = candidates.findIndex(
      ({ link }) => (link == null ? void 0 : link.id) === id
    );
    if (selected < 0) return null;
    const root = content.parent() ?? content;
    const primary = candidates[selected];
    const articleView = ownPostElements(
      primary.element,
      '[data-testid="' + _siteText2 + 'ArticleReadView"]'
    )[0];
    const title =
      (_a =
        articleView == null
          ? void 0
          : articleView.query(
              '[data-testid="' + _siteText2 + '-article-title"]'
            )) == null
        ? void 0
        : _a.text().trim();
    const articleText =
      articleView == null
        ? void 0
        : articleView.query(
            '[data-testid="' + _siteText2 + 'ArticleRichTextView"]'
          );
    const hasArticleText =
      !!articleText &&
      (!!articleText.text().trim() ||
        !!articleText.query('img, video, audio, iframe'));
    if (
      articleView &&
      !hasArticleText &&
      !primary.element.query('[data-testid="' + _siteText3 + 'Text"]')
    )
      return null;
    const articleHtml = hasArticleText
      ? articleView == null
        ? void 0
        : articleView.clone()
      : void 0;
    if (articleHtml) {
      for (const element of articleHtml.queryAll(
        '[data-testid="' +
          _siteText2 +
          '-article-title"], [role="group"], [role="status"]'
      )) {
        if (!insideArticleText(element)) element.remove();
      }
    }
    const hasArticle = !!(articleHtml && title);
    const posts = [];
    const seen = new Set(hasArticle ? [id] : []);
    for (const { element, link } of candidates.slice(
      selected + (hasArticle ? 1 : 0)
    )) {
      if (!link || seen.has(link.id)) continue;
      if (
        !(link.id === id && articleHtml) &&
        !element.query(
          '[data-testid="' +
            _siteText3 +
            'Text"], [data-testid="' +
            _siteText3 +
            'Photo"] img, [data-testid="card.wrapper"] a, video'
        )
      )
        continue;
      seen.add(link.id);
      const profile = author(element, url, root);
      posts.push({
        pageUrl: link.href,
        ...(profile
          ? {
              author: profile,
            }
          : {}),
        date: utils.parseTime(link.time.attr('datetime') ?? void 0),
        content: {
          html: link.id === id && articleHtml ? articleHtml : element,
        },
      });
    }
    if (articleHtml && title) {
      const profile = author(primary.element, url, root);
      return {
        article: {
          pageUrl: url,
          title,
          ...(profile
            ? {
                author: profile,
              }
            : {}),
          date: utils.parseTime(
            ((_b = primary.link) == null ? void 0 : _b.time.attr('datetime')) ??
              void 0
          ),
          content: {
            html: articleHtml,
          },
        },
        ...(posts.length
          ? {
              discussion: {
                pageUrl: url,
                posts,
              },
            }
          : {}),
      };
    }
    if (
      ((_c = posts[0]) == null ? void 0 : _c.pageUrl) !==
      ((_d = primary.link) == null ? void 0 : _d.href)
    )
      return null;
    return {
      discussion: {
        pageUrl: url,
        posts,
      },
    };
  },
};

export { rule };
