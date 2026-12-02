const rule = {
  parse: ({ content, url, utils }) => {
    const post = content.query('article.post-card');
    const title = post?.query('.card__title h2')?.text().trim();
    const source = post?.query('.content.custom');
    if (!post || !title || !source) return null;
    const body = source.clone();
    for (const gutter of body.queryAll('.line-numbers-wrapper'))
      gutter.remove();
    const name = post.query('.post-meta .author')?.text().trim();
    const tags = post
      .queryAll('.card__actions a[href*="/tags/"]')
      .map((tag) => {
        const href = tag.attr('href');
        return {
          label: tag.text().trim(),
          ...(href ? { uri: new URL(href, url).href } : {}),
        };
      });
    return {
      article: {
        pageUrl: url,
        title,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          post.query('.post-meta time[datetime]')?.attr('datetime') ?? void 0
        ),
        ...(tags.length ? { tags } : {}),
      },
    };
  },
};

export { rule };
