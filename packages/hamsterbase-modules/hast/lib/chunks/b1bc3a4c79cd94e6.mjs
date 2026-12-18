const rule = {
  parse: ({ content, url }) => {
    var _a;
    const title =
      (_a = content.query('main.memo h1')) == null ? void 0 : _a.text().trim();
    const body = content.query('main.memo .paperBody');
    if (!title || !body) return null;
    const absolute = (href) => {
      if (!href) return void 0;
      try {
        return new URL(href, url).href;
      } catch {
        return href;
      }
    };
    const authors = content
      .queryAll('main.memo .author-list .author')
      .map((element) => {
        var _a2, _b, _c;
        const link = element.query('address.name a');
        const name =
          (link == null ? void 0 : link.text().trim()) ||
          ((_a2 = element.query('address.name')) == null
            ? void 0
            : _a2.text().trim());
        if (!name) return null;
        const avatarUrl =
          (_c =
            (_b = element.query('.photo img')) == null
              ? void 0
              : _b.attr('src')) == null
            ? void 0
            : _c.trim();
        const authorUrl = absolute(
          (link == null ? void 0 : link.attr('href')) ?? null
        );
        return {
          name,
          ...(authorUrl ? { url: authorUrl } : {}),
          ...(avatarUrl ? { avatarUrl } : {}),
        };
      })
      .filter((author) => author !== null);
    return {
      article: {
        pageUrl: url,
        title,
        ...(authors.length
          ? { author: authors.length === 1 ? authors[0] : authors }
          : {}),
        content: { html: body },
      },
    };
  },
};

export { rule };
