const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1')?.text().trim();
    const body = content.query('.article-body-viewer-selector')?.clone();
    if (!title || !body) return null;
    const author = content.query('a[rel="author"]');
    const date = content
      .parent()
      ?.query('meta[property="article:published_time"]')
      ?.attr('content');
    for (const element of body.queryAll(
      '.ad-slot-container, .ad-slot, figure[data-spacefinder-role="richLink"], button, footer'
    ))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        author: author
          ? {
              name: author.text().trim(),
              url: author.attr('href') ?? void 0,
            }
          : void 0,
        date: utils.parseTime(date ?? void 0),
        content: { html: body },
      },
    };
  },
};

export { rule };
