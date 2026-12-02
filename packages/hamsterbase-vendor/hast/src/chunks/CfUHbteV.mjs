const rule = {
  parse: ({ content, url, utils }) => {
    const post = content.query('.post.hentry');
    const title = post?.query('.post-title')?.text().trim();
    const body = post?.query('.post-body');
    if (!post || !title || !body) return null;
    const name = post.query('.post-author .fn')?.text().trim();
    const date = post.query('.post-timestamp .published')?.attr('title');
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
