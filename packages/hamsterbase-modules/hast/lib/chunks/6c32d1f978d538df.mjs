const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const source = content.query('main');
    const title =
      (_a = source == null ? void 0 : source.query(':scope > div > h1')) == null
        ? void 0
        : _a.text().trim();
    const time = source == null ? void 0 : source.query(':scope > div > time');
    if (!source || !title || !time) return null;
    const author = content.query('header a[class*="Layout_homeLink"]');
    const body = source.clone();
    (_c =
      (_b = body.query(':scope > div > h1')) == null ? void 0 : _b.parent()) ==
    null
      ? void 0
      : _c.remove();
    return {
      article: {
        title,
        pageUrl: url,
        author: author
          ? {
              name: author.text().trim(),
              url: author.attr('href') ?? void 0,
            }
          : void 0,
        date: utils.parseTime(time.attr('datetime') ?? time.text()),
        content: { html: body },
      },
    };
  },
};

export { rule };
