const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('article.entry h1.entry-title')) == null
        ? void 0
        : _a.text().trim();
    const body =
      (_b = content.query('article.entry .entry-content')) == null
        ? void 0
        : _b.clone();
    if (!title || !body) return null;
    const author = content.query('article.entry .entry-info .vcard a');
    const date =
      (_c = content.query('article.entry time.published')) == null
        ? void 0
        : _c.attr('datetime');
    for (const element of body.queryAll('#ez-toc-container')) element.remove();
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
