const rule = {
  parse: ({ content, url }) => {
    var _a, _b;
    const article = content.query('main article');
    const title =
      (_a = article == null ? void 0 : article.query('header h1')) == null
        ? void 0
        : _a.text().trim();
    if (!(article == null ? void 0 : article.query('.page-content')) || !title)
      return null;
    const body = article.clone();
    (_b = body.query('header')) == null ? void 0 : _b.remove();
    return { article: { pageUrl: url, title, content: { html: body } } };
  },
};

export { rule };
