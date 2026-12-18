const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d;
    const title =
      (_a = content.query('main h1')) == null ? void 0 : _a.text().trim();
    const body = content.query(
      'article[class*="contentfulRichText_richText__"]'
    );
    if (!title || !body) return null;
    const name =
      (_c =
        (_b = content.parent()) == null
          ? void 0
          : _b.query('meta[name="author"]')) == null
        ? void 0
        : _c.attr('content');
    const date =
      (_d = content.query('main time[datetime]')) == null
        ? void 0
        : _d.attr('datetime');
    return {
      article: {
        title,
        pageUrl: url,
        author: name ? { name } : void 0,
        date: utils.parseTime(date ?? void 0),
        content: { html: body },
      },
    };
  },
};

export { rule };
