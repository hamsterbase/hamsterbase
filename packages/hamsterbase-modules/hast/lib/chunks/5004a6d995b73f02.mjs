const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const page = content.query('main#content');
    const title =
      (_a = page == null ? void 0 : page.query(':scope > header h1')) == null
        ? void 0
        : _a.text().trim();
    const body = page == null ? void 0 : page.query(':scope > section');
    if (!title || !body) return null;
    const name =
      (_b = page.query('header .author')) == null ? void 0 : _b.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          (_c = page.query('header .created')) == null
            ? void 0
            : _c.text().trim()
        ),
      },
    };
  },
};

export { rule };
