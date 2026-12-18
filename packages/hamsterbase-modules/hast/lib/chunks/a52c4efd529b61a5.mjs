const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('.single__title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('article.single__contents');
    if (!title || !body) return null;
    const root = content.parent() ?? content;
    const name =
      (_b = root.query('meta[name="author"]')) == null
        ? void 0
        : _b.attr('content');
    const html = body.clone();
    for (const element of html.queryAll(
      '.anchor, .copy-code-button, .highlight .lntable .lntd:first-child'
    ))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          ((_c = root.query('meta[property="article:published_time"]')) == null
            ? void 0
            : _c.attr('content')) ?? void 0
        ),
        content: { html },
      },
    };
  },
};

export { rule };
