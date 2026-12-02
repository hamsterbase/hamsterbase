const rule = {
  parse: ({ content, url, utils }) => {
    const post = content.query('article.post');
    const title = post?.query('.post-title')?.text().trim();
    const source = post?.query('.post-content');
    if (!post || !title || !source) return null;
    const body = source.clone();
    for (const cell of body.queryAll('table.lntable td'))
      if (cell.query('.lnt') && !cell.query('code[data-lang]')) cell.remove();
    const name = post
      .query('.post-copyright .copyright-item .item-content')
      ?.text()
      .trim();
    const date = post.query('.post-time')?.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        author: name ? { name } : void 0,
        date: utils.parseTime(date),
        content: { html: body },
      },
    };
  },
};

export { rule };
