const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const intro = content.query('[class*="MarkdownLayout_intro__"]');
    const title =
      (_a = intro == null ? void 0 : intro.query('h1')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('.markdown');
    if (!title || !body) return null;
    const name =
      (_b =
        intro == null
          ? void 0
          : intro.query(
              '[class*="PostDetails_author__"] [class*="PostDetails_value__"]'
            )) == null
        ? void 0
        : _b.text().trim();
    return {
      article: {
        pageUrl: url,
        title,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          (_c =
            intro == null
              ? void 0
              : intro.query(
                  '[class*="PostDetails_date__"] [class*="PostDetails_value__"]'
                )) == null
            ? void 0
            : _c.text().trim()
        ),
      },
    };
  },
};

export { rule };
