const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1._2zeTMs')?.text().trim();
    const body = content.query('article._2rhmJa');
    if (!title || !body) return null;
    const profile = content.query('.rEsl9f .FxYr8x a');
    const name = profile?.text().trim();
    const href = profile?.attr('href');
    const posts = [];
    for (const item of content.queryAll('[id^="comment-"]')) {
      const text = item.query('._2bDGm4');
      if (!text) continue;
      const author = item.query('._23G05g a');
      const authorName = author?.text().trim();
      const authorUrl = author?.attr('href');
      posts.push({
        pageUrl: `${url.split('#')[0]}#${item.attr('id')}`,
        ...(authorName
          ? {
              author: {
                name: authorName,
                ...(authorUrl ? { url: new URL(authorUrl, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(item.query('time')?.attr('datetime') ?? void 0),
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
          content.query('.rEsl9f time')?.attr('datetime') ?? void 0
        ),
      },
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
