const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1.hero-main-title')?.text().trim();
    const body = content.query('main.article .text-content > .underline-a');
    if (!title || !body) return null;
    const profile = content.query('.author-name a');
    const name = profile?.text().trim();
    const href = profile?.attr('href');
    const avatarUrl = content.query('.author img.avatar')?.attr('src');
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
                ...(avatarUrl ? { avatarUrl } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          content.query('.article-date')?.text().trim(),
          'MMM D, YYYY'
        ),
      },
    };
  },
};

export { rule };
