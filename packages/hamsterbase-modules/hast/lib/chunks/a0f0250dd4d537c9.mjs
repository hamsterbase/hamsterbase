const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const post = content.query('article.post');
    const title =
      (_a = post == null ? void 0 : post.query('.post-title')) == null
        ? void 0
        : _a.text().trim();
    const source = post == null ? void 0 : post.query('.post-content');
    if (!post || !title || !source) return null;
    const body = source.clone();
    for (const cell of body.queryAll('table.lntable td'))
      if (cell.query('.lnt') && !cell.query('code[data-lang]')) cell.remove();
    const name =
      (_b = post.query('.post-copyright .copyright-item .item-content')) == null
        ? void 0
        : _b.text().trim();
    const date =
      (_c = post.query('.post-time')) == null ? void 0 : _c.text().trim();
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
