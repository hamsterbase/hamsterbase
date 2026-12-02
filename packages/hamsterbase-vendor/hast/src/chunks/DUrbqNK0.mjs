const _siteText = String.fromCodePoint(116, 119, 101, 101, 116);
const rule = {
  parse: ({ content, url, utils }) => {
    const article = content.query('main article');
    const title = article?.query(':scope > header h1')?.text().trim();
    if (!article?.query(':scope > .prose') || !title) return null;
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
          article
            .query(':scope > header img[alt]:not([alt=""])')
            ?.attr('src') ?? void 0,
        date: utils.parseTime(
          article.query(':scope > header time')?.attr('datetime') ?? void 0
        ),
      },
    };
  },
};

export { rule };
