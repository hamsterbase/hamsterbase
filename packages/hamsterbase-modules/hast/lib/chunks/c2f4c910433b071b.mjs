import {
  postId,
  ancestorCount,
  ancestorsWithin,
  permalink,
  ownPostElements,
} from './53e7e83ea769bf2b.mjs';

const _siteText3 = String.fromCodePoint(116, 119, 101, 101, 116);
const _siteText2 = String.fromCodePoint(116, 119, 105, 116, 116, 101, 114);
const _siteText = String.fromCodePoint(84, 119, 101, 101, 116);
function avatarUrl(element, root) {
  var _a, _b, _c;
  const image = ownPostElements(
    element,
    '[data-testid="' + _siteText + '-User-Avatar"] img'
  )[0];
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
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d;
    const id = postId(url);
    const column = content.query('[data-testid="primaryColumn"]');
    if (!id || !column) return null;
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
