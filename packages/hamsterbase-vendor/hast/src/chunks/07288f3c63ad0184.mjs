const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('.blog-item-title .entry-title')?.text().trim();
    const body = content.query('.blog-item-content');
    if (!title || !body) return null;
    const author = content.query('.blog-meta-item--author .blog-author-name');
    const date = content
      .parent()
      ?.query('meta[itemprop="datePublished"]')
      ?.attr('content');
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
