const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const post = content.query('article.post-card');
    const title =
      (_a = post == null ? void 0 : post.query('.card__title h2')) == null
        ? void 0
        : _a.text().trim();
    const source = post == null ? void 0 : post.query('.content.custom');
    if (!post || !title || !source) return null;
    const body = source.clone();
    for (const gutter of body.queryAll('.line-numbers-wrapper'))
      gutter.remove();
    const name =
      (_b = post.query('.post-meta .author')) == null
        ? void 0
        : _b.text().trim();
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
          ((_c = post.query('.post-meta time[datetime]')) == null
            ? void 0
            : _c.attr('datetime')) ?? void 0
        ),
        ...(tags.length ? { tags } : {}),
      },
    };
  },
};

export { rule };
