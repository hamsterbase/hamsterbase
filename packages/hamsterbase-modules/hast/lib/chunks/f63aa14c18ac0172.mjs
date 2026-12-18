const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const article = content.query('article');
    const title =
      (_a = article == null ? void 0 : article.query('h1')) == null
        ? void 0
        : _a.text().trim();
    const subtitle = article == null ? void 0 : article.query('.subtitle');
    if (!article || !title || !subtitle) return null;
    const author = subtitle.query('a');
    const name = author == null ? void 0 : author.text().trim();
    const href = author == null ? void 0 : author.attr('href');
    const body = article.clone();
    for (const element of body.queryAll(
      ':scope > h1, .subtitle, .signature, img.header'
    ))
      element.remove();
    return {
      article: {
        pageUrl: url,
        title,
        content: { html: body },
        headerImage:
          ((_b = article.query('img.header')) == null
            ? void 0
            : _b.attr('src')) ?? void 0,
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          (_c = subtitle.text().match(/\d{4}-\d{2}-\d{2}/)) == null
            ? void 0
            : _c[0]
        ),
      },
    };
  },
};

export { rule };
