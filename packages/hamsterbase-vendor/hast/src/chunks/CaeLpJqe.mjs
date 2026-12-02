const rule = {
  parse: ({ content, url, utils }) => {
    const post = content.query('article.post-block');
    const title = post?.query('.post-title')?.text().trim();
    const body = post?.query('.post-body');
    if (!title || !body) return null;
    const name = content.query('.site-author-name')?.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          post?.query('time[itemprop="dateCreated"]')?.attr('datetime') ??
            void 0
        ),
        content: { html: body },
      },
    };
  },
};

export { rule };
