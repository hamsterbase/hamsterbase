const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1.originalPage_title')?.text().trim();
    const body = content.query(
      '.articlePage_content .public-DraftEditor-content'
    );
    if (!title || !body) return null;
    const profile = content.query('.originalPage_userInfo a.avatar');
    const name = profile?.query('.avatar_text')?.text().trim();
    const href = profile?.attr('href');
    const avatarUrl = profile?.query('img.avatar_img')?.attr('src');
    const posts = [];
    for (const item of content.queryAll('.originalPage_comments li.comment')) {
      const text = item.query('.comment_body');
      if (!text) continue;
      const author = item.query('.comment_name a');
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
        date: utils.parseTime(
          item
            .query('.comment_name small')
            ?.text()
            .replace(/^\s*・/, '')
            .trim()
        ),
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
                ...(avatarUrl ? { avatarUrl } : {}),
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          content.query('.originalPage_userInfo span[title]')?.attr('title') ??
            void 0
        ),
      },
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
