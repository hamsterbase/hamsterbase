const rule = {
  parse: ({ content, url, utils }) => {
    const post = content.query('article.post-content');
    const title = post?.query('.post-title')?.text().trim();
    const body = post?.query('.post-body');
    if (!post || !title || !body) return null;
    const name = content.query('.site-author-name')?.text().trim();
    const date =
      post.query('.post-header time[itemprop="dateCreated datePublished"]') ??
      post.query('.post-header time');
    return {
      article: {
        title,
        pageUrl: url,
        author: name ? { name } : void 0,
        date: utils.parseTime(date?.attr('datetime') ?? date?.text()),
        content: { html: body },
      },
    };
  },
};

export { rule };
