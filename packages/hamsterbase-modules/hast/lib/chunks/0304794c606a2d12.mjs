const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('.post-header__title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('.post-content');
    if (!title || !body) return null;
    const name =
      (_b = content.query('.post-author__name')) == null
        ? void 0
        : _b.text().trim();
    const date =
      (_c = content.query('.post-header__date')) == null
        ? void 0
        : _c.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        author: name ? { name } : void 0,
        date: utils.parseTime(date),
        content: { html: body },
      },
    };
  },
};

export { rule };
