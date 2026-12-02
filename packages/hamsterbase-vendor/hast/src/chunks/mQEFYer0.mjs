const rule = {
  parse: ({ content, url }) => {
    const title = content.query('main.memo h1')?.text().trim();
    const body = content.query('main.memo .paperBody');
    if (!title || !body) return null;
    const absolute = (href) => {
      if (!href) return void 0;
      try {
        return new URL(href, url).href;
      } catch {
        return href;
      }
    };
    const authors = content
      .queryAll('main.memo .author-list .author')
      .map((element) => {
        const link = element.query('address.name a');
        const name =
          link?.text().trim() || element.query('address.name')?.text().trim();
        if (!name) return null;
        const avatarUrl = element.query('.photo img')?.attr('src')?.trim();
        const authorUrl = absolute(link?.attr('href') ?? null);
        return {
          name,
          ...(authorUrl ? { url: authorUrl } : {}),
          ...(avatarUrl ? { avatarUrl } : {}),
        };
      })
      .filter((author) => author !== null);
    return {
      article: {
        pageUrl: url,
        title,
        ...(authors.length
          ? { author: authors.length === 1 ? authors[0] : authors }
          : {}),
        content: { html: body },
      },
    };
  },
};

export { rule };
