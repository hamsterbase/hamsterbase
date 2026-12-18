const rule = {
  parse: ({ content, url }) => {
    var _a;
    const body =
      (_a = content.query('main.page .theme-default-content')) == null
        ? void 0
        : _a.clone();
    if (!body) return null;
    for (const anchor of body.queryAll('a.header-anchor')) anchor.remove();
    const heading = body.query(':scope > h1');
    const title = heading == null ? void 0 : heading.text().trim();
    if (!title) return null;
    heading.remove();
    return { article: { title, pageUrl: url, content: { html: body } } };
  },
};

export { rule };
