const rule = {
  parse: ({ content, url }) => {
    const title = content.query('.posts-container h1.title')?.text().trim();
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
      const name = profile?.text().trim();
      const href = profile?.attr('href');
      const time = item.query(
        '.content-post-header [data-action="created-time"]'
      );
      const timestamp = Number(time?.attr('data-timestamp'));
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
