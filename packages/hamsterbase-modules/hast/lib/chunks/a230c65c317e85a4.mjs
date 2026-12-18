const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d;
    const title =
      (_a = content.query('h1')) == null ? void 0 : _a.text().trim();
    const body =
      (_b = content.query('.article-body-viewer-selector')) == null
        ? void 0
        : _b.clone();
    if (!title || !body) return null;
    const author = content.query('a[rel="author"]');
    const date =
      (_d =
        (_c = content.parent()) == null
          ? void 0
          : _c.query('meta[property="article:published_time"]')) == null
        ? void 0
        : _d.attr('content');
    for (const element of body.queryAll(
      '.ad-slot-container, .ad-slot, figure[data-spacefinder-role="richLink"], button, footer'
    ))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        author: author
          ? {
              name: author.text().trim(),
              url: author.attr('href') ?? void 0,
            }
          : void 0,
        date: utils.parseTime(date ?? void 0),
        content: { html: body },
      },
    };
  },
};

export { rule };
