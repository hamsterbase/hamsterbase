const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d;
    const article = content.query('article');
    const title =
      (_a = article == null ? void 0 : article.query('.pw-post-title')) == null
        ? void 0
        : _a.text().trim();
    const body = article == null ? void 0 : article.query('section > div');
    if (
      !title ||
      !(body == null ? void 0 : body.query('.pw-post-body-paragraph'))
    )
      return null;
    const root = content.parent() ?? content;
    const name =
      (_b = root.query('meta[name="author"]')) == null
        ? void 0
        : _b.attr('content');
    const published =
      article == null
        ? void 0
        : article
            .queryAll('.speechify-ignore span')
            .map((element) => element.text().trim())
            .find((value) => /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(value));
    const html = body.clone();
    for (const element of html.queryAll(':scope > div')) {
      if (!element.query('[data-selectable-paragraph], figure, pre'))
        element.remove();
    }
    for (const element of html.queryAll('.pw-post-title, .speechify-ignore'))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name
          ? {
              author: {
                name,
                url:
                  ((_c = root.query('meta[property="article:author"]')) == null
                    ? void 0
                    : _c.attr('content')) ?? void 0,
              },
            }
          : {}),
        date: utils.parseTime(
          published ??
            ((_d = root.query('meta[property="article:published_time"]')) ==
            null
              ? void 0
              : _d.attr('content')) ??
            void 0
        ),
        content: { html },
      },
    };
  },
};

export { rule };
