const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('article.post h1.post-title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('article.post .post-content');
    if (!title || !body) return null;
    const credit = content
      .queryAll('.post-copyright .copyright-item')
      .find((item) => {
        var _a2;
        return (
          ((_a2 = item.query('.item-title')) == null
            ? void 0
            : _a2.text().trim()) === 'Author'
        );
      });
    const name =
      (_b = credit == null ? void 0 : credit.query('.item-content')) == null
        ? void 0
        : _b.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          (_c = content.query('.post-header .post-time')) == null
            ? void 0
            : _c.text().trim()
        ),
      },
    };
  },
};

export { rule };
