const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const title =
      (_a = content.query('.article--title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('.article--content');
    if (!title || !body) return null;
    const profile = content.query('.artilce--meta2 .author a');
    const name = profile == null ? void 0 : profile.text().trim();
    const html = body.clone();
    for (const element of html.queryAll(
      '.article--bottomActions, .reward, .reward-box'
    ))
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
                  (profile == null ? void 0 : profile.attr('href')) ?? void 0,
              },
            }
          : {}),
        date: utils.parseTime(
          (_b = content.query('.artilce--meta2 time')) == null
            ? void 0
            : _b.text()
        ),
        content: { html },
      },
    };
  },
};

export { rule };
