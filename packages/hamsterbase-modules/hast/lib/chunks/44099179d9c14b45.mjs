const rule = {
  parse: ({ content, url }) => {
    var _a, _b;
    if (!content.query('ul.navigation') || !content.query(':scope > h2'))
      return null;
    const page = new URL(url);
    const path = (pathname) => pathname.replace(/\/index\.html$/, '/');
    const title =
      (_a = content.queryAll('ul.navigation a[href]').find((link) => {
        const target = new URL(link.attr('href'), url);
        return (
          target.origin === page.origin &&
          path(target.pathname) === path(page.pathname)
        );
      })) == null
        ? void 0
        : _a.text().trim();
    if (!title) return null;
    const body = content.clone();
    (_b = body.query('ul.navigation')) == null ? void 0 : _b.remove();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
      },
    };
  },
};

export { rule };
