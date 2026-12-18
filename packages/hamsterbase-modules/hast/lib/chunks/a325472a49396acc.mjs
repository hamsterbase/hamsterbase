const rule = {
  parse: ({ content, url }) => {
    var _a;
    const title =
      (_a = content.query('.posts-container h1.title')) == null
        ? void 0
        : _a.text().trim();
    if (!title) return null;
    const posts = [];
    for (const item of content.queryAll(
      '.posts-container section.content-post'
    )) {
      const body = item.query('.post-content');
      if (!body) continue;
      const profile = item.query(
        '.content-post-header .content-post-author-name'
      );
      const name = profile == null ? void 0 : profile.text().trim();
      const href = profile == null ? void 0 : profile.attr('href');
      const time = item.query(
        '.content-post-header [data-action="created-time"]'
      );
      const timestamp = Number(
        time == null ? void 0 : time.attr('data-timestamp')
      );
      const id = item.attr('id');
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
        ...(time
          ? {
              date: {
                timeString: time.text().trim(),
                ...(Number.isFinite(timestamp) && timestamp > 0
                  ? { timestamp }
                  : {}),
              },
            }
          : {}),
        content: { html: body },
      });
    }
    return posts.length ? { discussion: { title, pageUrl: url, posts } } : null;
  },
};

export { rule };
