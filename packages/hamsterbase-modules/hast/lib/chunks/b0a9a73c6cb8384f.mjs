const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('h1.display-4')) == null ? void 0 : _a.text().trim();
    const body = content.query('#article');
    if (!title || !body) return null;
    const copyright =
      (_b = content.query('footer p.small.lead')) == null
        ? void 0
        : _b.text().trim();
    const name =
      copyright == null
        ? void 0
        : copyright.replace(/^©\s*\d{4}\s*/, '').trim();
    const date =
      (_c = content.query('h1 + h3 + p.font-italic')) == null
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
