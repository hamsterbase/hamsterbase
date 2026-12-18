const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('.blog-item-title .entry-title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('.blog-item-content');
    if (!title || !body) return null;
    const author = content.query('.blog-meta-item--author .blog-author-name');
    const date =
      (_c =
        (_b = content.parent()) == null
          ? void 0
          : _b.query('meta[itemprop="datePublished"]')) == null
        ? void 0
        : _c.attr('content');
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
