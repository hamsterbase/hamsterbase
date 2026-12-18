const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const post = content.query('article.post-content');
    const title =
      (_a = post == null ? void 0 : post.query('.post-title')) == null
        ? void 0
        : _a.text().trim();
    const body = post == null ? void 0 : post.query('.post-body');
    if (!post || !title || !body) return null;
    const name =
      (_b = content.query('.site-author-name')) == null
        ? void 0
        : _b.text().trim();
    const date =
      post.query('.post-header time[itemprop="dateCreated datePublished"]') ??
      post.query('.post-header time');
    return {
      article: {
        title,
        pageUrl: url,
        author: name ? { name } : void 0,
        date: utils.parseTime(
          (date == null ? void 0 : date.attr('datetime')) ??
            (date == null ? void 0 : date.text())
        ),
        content: { html: body },
      },
    };
  },
};

export { rule };
