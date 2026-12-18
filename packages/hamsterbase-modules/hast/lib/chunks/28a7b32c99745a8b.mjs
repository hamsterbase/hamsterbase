const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('main section h1')) == null
        ? void 0
        : _a.text().trim();
    const body =
      (_b = content.query('main section article.prose')) == null
        ? void 0
        : _b.clone();
    if (!title || !body) return null;
    const date =
      (_c = content.query('main section h1 + div p')) == null
        ? void 0
        : _c
            .text()
            .replace(/\s*\([^)]*\)\s*$/, '')
            .trim();
    for (const element of body.queryAll('div.group > div.absolute'))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        date: utils.parseTime(date ?? void 0),
        content: { html: body },
      },
    };
  },
};

export { rule };
