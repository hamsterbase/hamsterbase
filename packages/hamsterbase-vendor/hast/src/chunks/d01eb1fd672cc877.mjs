const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1.article_title')?.text().trim();
    const body = content.query('article.article_content');
    if (!title || !body) return null;
    const profile = content.query('.author_container .author a');
    const name = profile?.text().trim();
    const href = profile?.attr('href');
    const avatarUrl = content.query('.author_avatar img')?.attr('src');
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
          content
            .query('.published_time')
            ?.text()
            .replace(/^发布于：\s*/, '')
            .trim(),
          'YYYY-MM-DD HH:mm'
        ),
      },
    };
  },
};

export { rule };
