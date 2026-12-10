const rule = {
  parse: ({ content, url, utils }) => {
    const article = content.query('article.post');
    const title = article?.query('.entry-header .page-title')?.text().trim();
    const body = article?.query('.entry-content')?.clone();
    if (!title || !body) return null;
    for (const widget of body.queryAll('.sharedaddy, #jp-relatedposts'))
      widget.remove();
    const author = article.query('.entry-header .ct-meta-element-author');
    const name = author?.text().trim();
    const href = author?.attr('href');
    return {
      article: {
        pageUrl: url,
        title,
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
          article.query('.meta-date time')?.attr('datetime') ?? void 0
        ),
      },
    };
  },
};

export { rule };
