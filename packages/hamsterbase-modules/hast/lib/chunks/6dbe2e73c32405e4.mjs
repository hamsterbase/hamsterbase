const _siteText = String.fromCodePoint(116, 119, 101, 101, 116);
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const article = content.query('main article');
    const title =
      (_a = article == null ? void 0 : article.query(':scope > header h1')) ==
      null
        ? void 0
        : _a.text().trim();
    if (
      !(article == null ? void 0 : article.query(':scope > .prose')) ||
      !title
    )
      return null;
    const body = article.clone();
    for (const element of body.queryAll(
      ':scope > header > :not(p), .prose .not-prose[class*="blur-"], .prose a > span > img, [class*="' +
        _siteText +
        '-actions_actions__"], [class*="' +
        _siteText +
        '-replies_replies__"], [class*="' +
        _siteText +
        '-header_authorFollow__"], [class*="' +
        _siteText +
        '-info_infoLink__"]'
    ))
      element.remove();
    return {
      article: {
        pageUrl: url,
        title,
        content: {
          html: body,
        },
        headerImage:
          ((_b = article.query(':scope > header img[alt]:not([alt=""])')) ==
          null
            ? void 0
            : _b.attr('src')) ?? void 0,
        date: utils.parseTime(
          ((_c = article.query(':scope > header time')) == null
            ? void 0
            : _c.attr('datetime')) ?? void 0
        ),
      },
    };
  },
};

export { rule };
