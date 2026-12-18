const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const article = content.query('article.post');
    const title =
      (_a =
        article == null
          ? void 0
          : article.query('.entry-header .page-title')) == null
        ? void 0
        : _a.text().trim();
    const body =
      (_b = article == null ? void 0 : article.query('.entry-content')) == null
        ? void 0
        : _b.clone();
    if (!title || !body) return null;
    for (const widget of body.queryAll('.sharedaddy, #jp-relatedposts'))
      widget.remove();
    const author = article.query('.entry-header .ct-meta-element-author');
    const name = author == null ? void 0 : author.text().trim();
    const href = author == null ? void 0 : author.attr('href');
    return {
      article: {
        pageUrl: url,
        title,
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
          ((_c = article.query('.meta-date time')) == null
            ? void 0
            : _c.attr('datetime')) ?? void 0
        ),
      },
    };
  },
};

export { rule };
