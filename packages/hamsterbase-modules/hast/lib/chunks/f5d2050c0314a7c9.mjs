const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d, _e;
    const post = content.query('article.post');
    const title =
      (_a = post == null ? void 0 : post.query('.post-title')) == null
        ? void 0
        : _a.text().trim();
    const source = post == null ? void 0 : post.query('.post-body');
    if (!post || !title || !source) return null;
    const body = source.clone();
    (_b = body.query('#tocBox')) == null ? void 0 : _b.remove();
    const name =
      (_d =
        (_c = content.parent()) == null
          ? void 0
          : _c.query('meta[name="author"]')) == null
        ? void 0
        : _d.attr('content');
    const date =
      (_e = post.query('time.dt-published')) == null
        ? void 0
        : _e.attr('datetime');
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
