const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('h1._2zeTMs')) == null ? void 0 : _a.text().trim();
    const body = content.query('article._2rhmJa');
    if (!title || !body) return null;
    const profile = content.query('.rEsl9f .FxYr8x a');
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    const posts = [];
    for (const item of content.queryAll('[id^="comment-"]')) {
      const text = item.query('._2bDGm4');
      if (!text) continue;
      const author = item.query('._23G05g a');
      const authorName = author == null ? void 0 : author.text().trim();
      const authorUrl = author == null ? void 0 : author.attr('href');
      posts.push({
        pageUrl: `${url.split('#')[0]}#${item.attr('id')}`,
        ...(authorName
          ? {
              author: {
                name: authorName,
                ...(authorUrl ? { url: new URL(authorUrl, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          ((_b = item.query('time')) == null ? void 0 : _b.attr('datetime')) ??
            void 0
        ),
        content: { html: text },
      });
    }
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          ((_c = content.query('.rEsl9f time')) == null
            ? void 0
            : _c.attr('datetime')) ?? void 0
        ),
      },
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
