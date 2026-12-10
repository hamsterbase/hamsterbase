const rule = {
  parse: ({ content, url }) => {
    const title = content.query('h1.header-title')?.text().trim();
    if (!title) return null;
    const posts = [];
    for (const item of content.queryAll('.post-stream article[id^="post_"]')) {
      const body = item.query('.cooked');
      if (!body) continue;
      const profile = item.query('.topic-meta-data .username a');
      const name = profile?.text().trim();
      const href = profile?.attr('href');
      const link = item.query('.topic-meta-data a.post-date')?.attr('href');
      const time = item.query('.topic-meta-data .relative-date');
      const timestamp = Number(time?.attr('data-time'));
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
        ...(time
          ? {
              date: {
                timeString: time.attr('title') ?? time.text().trim(),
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
