const rule = {
  parse: ({ content, url, utils }) => {
    if (!/^\/[^/]+\/[^/]+\/issues\/\d+\/?$/.test(new URL(url).pathname))
      return null;
    const title = content.query('h1')?.text().trim();
    if (!title || !content.query('.react-issue-body')) return null;
    const posts = [];
    for (const item of content.queryAll(
      '.react-issue-body, .react-issue-comment'
    )) {
      const body = item.query('.markdown-body');
      if (!body) continue;
      const profile = item.query(
        '[data-testid="issue-body-header-author"], a[data-testid="avatar-link"]'
      );
      const name = profile?.text().trim();
      const href = profile?.attr('href');
      const link = item
        .query('a[href*="#issue-"] , a[href*="#issuecomment-"]')
        ?.attr('href');
      posts.push({
        ...(link ? { pageUrl: new URL(link, url).href } : {}),
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          item.query('relative-time')?.attr('datetime') ?? void 0
        ),
        content: { html: body },
      });
    }
    return posts.length ? { discussion: { title, pageUrl: url, posts } } : null;
  },
};

export { rule };
