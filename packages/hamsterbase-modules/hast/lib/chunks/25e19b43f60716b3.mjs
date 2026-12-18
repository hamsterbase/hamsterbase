const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const post = content.query('#main article.post');
    const title =
      (_a = post == null ? void 0 : post.query('h1.post-title')) == null
        ? void 0
        : _a.text().trim();
    const body = post == null ? void 0 : post.query('.post-content');
    if (!title || !body) return null;
    const metadata = post
      .queryAll('.post-meta > li')
      .map((item) => item.text().trim());
    const name =
      (_b = metadata.find((text) => text.startsWith('\u4F5C\u8005\uFF1A'))) ==
      null
        ? void 0
        : _b.slice(3).trim();
    const time =
      (_c = metadata.find((text) => text.startsWith('\u65F6\u95F4\uFF1A'))) ==
      null
        ? void 0
        : _c.slice(3).trim();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(time),
      },
    };
  },
};

export { rule };
