const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1.post-title')?.text().trim();
    const body = content.query('.post-article .article');
    if (!title || !body) return null;
    const name = content.query('.article-author .uname')?.text().trim();
    const href = content
      .query('.article-author a.author-content')
      ?.attr('href');
    const posts = [];
    for (const item of content.queryAll('#comment_list .comment-item')) {
      const id = item.attr('id');
      if (!id || id === 'comment_0') continue;
      const text = item.query('.item-entry');
      if (!text) continue;
      const author = item.query('.item-title')?.text().trim();
      posts.push({
        pageUrl: `${url.split('#')[0]}#${id}`,
        ...(author ? { author: { name: author } } : {}),
        date: utils.parseTime(item.query('.meta > span')?.text().trim()),
        content: { html: text },
      });
    }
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
              },
            }
          : {}),
        date: utils.parseTime(
          content.query('.post-meta .meta-time')?.attr('title') ?? void 0
        ),
      },
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
