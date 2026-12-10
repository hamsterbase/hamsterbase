const rule = {
  parse: ({ content, url }) => {
    if (!content.query('ul.navigation') || !content.query(':scope > h2'))
      return null;
    const page = new URL(url);
    const path = (pathname) => pathname.replace(/\/index\.html$/, '/');
    const title = content
      .queryAll('ul.navigation a[href]')
      .find((link) => {
        const target = new URL(link.attr('href'), url);
        return (
          target.origin === page.origin &&
          path(target.pathname) === path(page.pathname)
        );
      })
      ?.text()
      .trim();
    if (!title) return null;
    const body = content.clone();
    body.query('ul.navigation')?.remove();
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
