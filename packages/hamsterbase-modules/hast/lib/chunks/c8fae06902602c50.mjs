const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const post = content.query('.post.hentry');
    const title =
      (_a = post == null ? void 0 : post.query('.post-title')) == null
        ? void 0
        : _a.text().trim();
    const body = post == null ? void 0 : post.query('.post-body');
    if (!post || !title || !body) return null;
    const name =
      (_b = post.query('.post-author .fn')) == null ? void 0 : _b.text().trim();
    const date =
      (_c = post.query('.post-timestamp .published')) == null
        ? void 0
        : _c.attr('title');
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
