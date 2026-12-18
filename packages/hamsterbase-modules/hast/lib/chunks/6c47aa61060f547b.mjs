const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d;
    const source = content.query('main article > content');
    const title =
      (_a = source == null ? void 0 : source.query('h1')) == null
        ? void 0
        : _a.text().trim();
    if (!source || !title) return null;
    const time = source.query('time');
    const author = content.query('nav .header a.internal-link');
    const body = source.clone();
    (_b = body.query('h1')) == null ? void 0 : _b.remove();
    (_d = (_c = body.query('time')) == null ? void 0 : _c.parent()) == null
      ? void 0
      : _d.remove();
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
        date: utils.parseTime(
          (time == null ? void 0 : time.attr('datetime')) ??
            (time == null ? void 0 : time.text())
        ),
        content: { html: body },
      },
    };
  },
};

export { rule };
