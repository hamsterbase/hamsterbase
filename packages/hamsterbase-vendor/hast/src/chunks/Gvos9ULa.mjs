const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('.single__title')?.text().trim();
    const body = content.query('article.single__contents');
    if (!title || !body) return null;
    const root = content.parent() ?? content;
    const name = root.query('meta[name="author"]')?.attr('content');
    const html = body.clone();
    for (const element of html.queryAll(
      '.anchor, .copy-code-button, .highlight .lntable .lntd:first-child'
    ))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          root
            .query('meta[property="article:published_time"]')
            ?.attr('content') ?? void 0
        ),
        content: { html },
      },
    };
  },
};

export { rule };
