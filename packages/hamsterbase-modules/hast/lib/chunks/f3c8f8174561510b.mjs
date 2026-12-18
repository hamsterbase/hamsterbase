const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('#articleContentId')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('#content_views');
    if (!title || !body) return null;
    const profile = content.query('.article-info-box .follow-nickName');
    const name = profile == null ? void 0 : profile.text().trim();
    const time =
      (_b = content.query('.article-info-box .time')) == null
        ? void 0
        : _b.text();
    const html = body.clone();
    for (const element of html.queryAll(
      '.toc, .hljs-button, .hide-preCode-box'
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
          (_c =
            time == null
              ? void 0
              : time.match(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/)) == null
            ? void 0
            : _c[0]
        ),
        content: { html },
      },
    };
  },
};

export { rule };
