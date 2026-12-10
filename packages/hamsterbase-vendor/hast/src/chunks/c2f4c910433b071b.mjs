import { statusId, permalink, isQuotedPost } from './53e7e83ea769bf2b.mjs';

const _siteText3 = String.fromCodePoint(116, 119, 101, 101, 116);
const _siteText2 = String.fromCodePoint(116, 119, 105, 116, 116, 101, 114);
const _siteText = String.fromCodePoint(84, 119, 101, 101, 116);
function avatarUrl(element, root) {
  const image = element.query(
    '[data-testid="' + _siteText + '-User-Avatar"] img'
  );
  if (!image) return void 0;
  const style = image.attr('style') ?? '';
  const background =
    /(?:^|;)\s*background-image\s*:\s*url\(\s*(['"]?)(.*?)\1\s*\)/i.exec(
      style
    )?.[2];
  if (background) return background;
  const variable =
    /(?:^|;)\s*background-image\s*:\s*var\(\s*(--sf-img-\d+)\s*\)/i.exec(
      style
    )?.[1];
  if (variable) {
    const declaration = new RegExp(
      `${variable}\\s*:\\s*url\\(\\s*(['"]?)(.*?)\\1\\s*\\)`,
      'i'
    );
    for (const sheet of root.queryAll('style')) {
      const value = declaration.exec(sheet.text())?.[2];
      if (value) return value;
    }
  }
  const src = image.attr('src') ?? void 0;
  return variable && src?.startsWith('data:image/svg+xml') ? void 0 : src;
}
function author(element, url, root) {
  const profile = element.query('[data-testid="User-Name"] a[href]');
  const name = profile?.text().trim();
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
function isMainArticleView(element) {
  let parent = element.parent();
  while (parent && parent.attr('data-testid') !== _siteText3) {
    if (isQuotedPost(parent)) return false;
    parent = parent.parent();
  }
  return !!parent;
}
const rule = {
  parse: ({ content, url, utils }) => {
    const id = statusId(url);
    const column = content.query('[data-testid="primaryColumn"]');
    if (!id || !column) return null;
    const candidates = column
      .queryAll('article[data-testid="' + _siteText3 + '"]')
      .filter((element) => !element.query('[data-testid="promotedIndicator"]'))
      .map((element) => ({
        element,
        link: permalink(element, url),
      }));
    const selected = candidates.findIndex(({ link }) => link?.id === id);
    if (selected < 0) return null;
    const root = content.parent() ?? content;
    const primary = candidates[selected];
    const articleView = primary.element
      .queryAll('[data-testid="' + _siteText2 + 'ArticleReadView"]')
      .find(isMainArticleView);
    const title = articleView
      ?.query('[data-testid="' + _siteText2 + '-article-title"]')
      ?.text()
      .trim();
    const articleText = articleView?.query(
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
    const articleHtml = hasArticleText ? articleView?.clone() : void 0;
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
          date: utils.parseTime(primary.link?.time.attr('datetime') ?? void 0),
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
    if (posts[0]?.pageUrl !== primary.link?.href) return null;
    return {
      discussion: {
        pageUrl: url,
        posts,
      },
    };
  },
};

export { rule };
