const rule = {
  parse: ({ content, url, utils }) => {
    const post = content.query('article.post');
    const title = post?.query('.post-title')?.text().trim();
    const source = post?.query('.post-body');
    if (!post || !title || !source) return null;
    const body = source.clone();
    body.query('#tocBox')?.remove();
    const name = content
      .parent()
      ?.query('meta[name="author"]')
      ?.attr('content');
    const date = post.query('time.dt-published')?.attr('datetime');
    return {
      article: {
        title,
        pageUrl: url,
        author: name ? { name } : void 0,
        date: utils.parseTime(date ?? void 0),
        content: { html: body },
      },
    };
  },
};

export { rule };
