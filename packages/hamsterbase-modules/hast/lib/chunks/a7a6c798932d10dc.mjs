const _siteText = String.fromCodePoint(
  115,
  115,
  112,
  97,
  105,
  46,
  99,
  111,
  109
);
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('#article-title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('.article-body .wangEditor-txt');
    if (!title || !body) return null;
    const profile =
      (_b = content.query('.article-header .nickname')) == null
        ? void 0
        : _b.parent();
    const name = profile == null ? void 0 : profile.text().trim();
    const html = body.clone();
    for (const paragraph of html.queryAll(':scope > p').reverse()) {
      if (
        paragraph.text().trim().startsWith('>') &&
        paragraph.query('a[href^="https://' + _siteText + '/"]')
      )
        paragraph.remove();
      else break;
    }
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
          (_c = content.query('.article-header .timer')) == null
            ? void 0
            : _c.text().trim()
        ),
        content: {
          html,
        },
      },
    };
  },
};

export { rule };
