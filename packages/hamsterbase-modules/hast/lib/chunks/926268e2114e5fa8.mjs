const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    if (!/^\/[^/]+\/[^/]+\/issues\/\d+\/?$/.test(new URL(url).pathname))
      return null;
    const title =
      (_a = content.query('h1')) == null ? void 0 : _a.text().trim();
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
      const name = profile == null ? void 0 : profile.text().trim();
      const href = profile == null ? void 0 : profile.attr('href');
      const link =
        (_b = item.query('a[href*="#issue-"] , a[href*="#issuecomment-"]')) ==
        null
          ? void 0
          : _b.attr('href');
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
          ((_c = item.query('relative-time')) == null
            ? void 0
            : _c.attr('datetime')) ?? void 0
        ),
        content: { html: body },
      });
    }
    return posts.length ? { discussion: { title, pageUrl: url, posts } } : null;
  },
};

export { rule };
