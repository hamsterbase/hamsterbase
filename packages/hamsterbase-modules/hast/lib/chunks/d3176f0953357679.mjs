const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const title =
      (_a = content.query('.jive-thread-messagebox .jive-subject')) == null
        ? void 0
        : _a.text().trim();
    if (!title) return null;
    const posts = [];
    for (const item of content.queryAll('.jive-thread-messagebox')) {
      const body = item.query('.jive-message-body');
      if (!body) continue;
      const profile = item.query('.jive-message-info a[href*="profile.jspa"]');
      const name = profile == null ? void 0 : profile.text().trim();
      const href = profile == null ? void 0 : profile.attr('href');
      const time = item
        .queryAll('.jive-message-info')
        .find((node) => node.text().includes('Posted on:'));
      const id =
        (_b = item.query('.jive-subject a[name]')) == null
          ? void 0
          : _b.attr('name');
      posts.push({
        ...(id ? { pageUrl: `${url.split('#')[0]}#${id}` } : {}),
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          time == null
            ? void 0
            : time
                .text()
                .replace(/Posted on:\s*/, '')
                .trim()
        ),
        content: { html: body },
      });
    }
    return posts.length ? { discussion: { title, pageUrl: url, posts } } : null;
  },
};

export { rule };
