const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('h1.hero-main-title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('main.article .text-content > .underline-a');
    if (!title || !body) return null;
    const profile = content.query('.author-name a');
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    const avatarUrl =
      (_b = content.query('.author img.avatar')) == null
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
          (_c = content.query('.article-date')) == null
            ? void 0
            : _c.text().trim(),
          'MMM D, YYYY'
        ),
      },
    };
  },
};

export { rule };
