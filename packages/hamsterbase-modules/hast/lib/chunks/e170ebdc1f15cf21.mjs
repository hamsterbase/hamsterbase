const rule = {
  parse: ({ content, url }) => {
    var _a, _b;
    const page = content.query('#container .content.body');
    const title =
      (_a = page == null ? void 0 : page.query('h1.title')) == null
        ? void 0
        : _a.text().trim();
    const body =
      (_b = page == null ? void 0 : page.query(':scope > div > .region')) ==
      null
        ? void 0
        : _b.clone();
    if (!title || !body) return null;
    for (const link of body.queryAll('.sect-links')) link.remove();
    return { article: { pageUrl: url, title, content: { html: body } } };
  },
};

export { rule };
