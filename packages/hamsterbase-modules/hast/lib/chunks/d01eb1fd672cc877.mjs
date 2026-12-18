const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('h1.article_title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('article.article_content');
    if (!title || !body) return null;
    const profile = content.query('.author_container .author a');
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    const avatarUrl =
      (_b = content.query('.author_avatar img')) == null
        ? void 0
        : _b.attr('src');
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
                ...(avatarUrl ? { avatarUrl } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          (_c = content.query('.published_time')) == null
            ? void 0
            : _c
                .text()
                .replace(/^发布于：\s*/, '')
                .trim(),
          'YYYY-MM-DD HH:mm'
        ),
      },
    };
  },
};

export { rule };
