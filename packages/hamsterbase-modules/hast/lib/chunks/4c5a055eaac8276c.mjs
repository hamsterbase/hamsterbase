const _siteText = String.fromCodePoint(99, 110, 98, 108, 111, 103, 115);
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const title =
      (_a = content.query('#cb_post_title_url')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('#' + _siteText + '_post_body');
    if (!title || !body) return null;
    const profile = content.query('#author_profile_detail a');
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    return {
      article: {
        title,
        pageUrl: url,
        content: {
          html: body,
        },
        ...(name
          ? {
              author: {
                name,
                ...(href
                  ? {
                      url: new URL(href, url).href,
                    }
                  : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          (_b = content.query('#post-date')) == null
            ? void 0
            : _b.text().trim(),
          'YYYY-MM-DD HH:mm'
        ),
      },
    };
  },
};

export { rule };
