const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const title =
      (_a = content.query('main h1')) == null ? void 0 : _a.text().trim();
    const body = content.query('main article [class*="Body_body__"]');
    if (!title || !body) return null;
    const date =
      (_b = content.query('[class*="HeroEngineering_date__"]')) == null
        ? void 0
        : _b
            .text()
            .replace(/^Published\s*/, '')
            .trim();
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
