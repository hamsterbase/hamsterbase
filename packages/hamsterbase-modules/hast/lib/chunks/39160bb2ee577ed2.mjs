const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const post = content.query('article.post-block');
    const title =
      (_a = post == null ? void 0 : post.query('.post-title')) == null
        ? void 0
        : _a.text().trim();
    const body = post == null ? void 0 : post.query('.post-body');
    if (!title || !body) return null;
    const name =
      (_b = content.query('.site-author-name')) == null
        ? void 0
        : _b.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          ((_c =
            post == null
              ? void 0
              : post.query('time[itemprop="dateCreated"]')) == null
            ? void 0
            : _c.attr('datetime')) ?? void 0
        ),
        content: { html: body },
      },
    };
  },
};

export { rule };
