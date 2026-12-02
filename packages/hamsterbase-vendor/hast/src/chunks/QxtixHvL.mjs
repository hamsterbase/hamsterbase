const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('article.entry h1.entry-title')?.text().trim();
    const body = content.query('article.entry .entry-content')?.clone();
    if (!title || !body) return null;
    const author = content.query('article.entry .entry-info .vcard a');
    const date = content
      .query('article.entry time.published')
      ?.attr('datetime');
    for (const element of body.queryAll('#ez-toc-container')) element.remove();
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
