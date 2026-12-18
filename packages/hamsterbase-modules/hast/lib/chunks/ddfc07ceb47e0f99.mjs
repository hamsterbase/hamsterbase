const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d, _e, _f;
    const title =
      (_a = content.query('h1.post-title')) == null ? void 0 : _a.text().trim();
    const body = content.query('.post-article .article');
    if (!title || !body) return null;
    const name =
      (_b = content.query('.article-author .uname')) == null
        ? void 0
        : _b.text().trim();
    const href =
      (_c = content.query('.article-author a.author-content')) == null
        ? void 0
        : _c.attr('href');
    const posts = [];
    for (const item of content.queryAll('#comment_list .comment-item')) {
      const id = item.attr('id');
      if (!id || id === 'comment_0') continue;
      const text = item.query('.item-entry');
      if (!text) continue;
      const author =
        (_d = item.query('.item-title')) == null ? void 0 : _d.text().trim();
      posts.push({
        pageUrl: `${url.split('#')[0]}#${id}`,
        ...(author ? { author: { name: author } } : {}),
        date: utils.parseTime(
          (_e = item.query('.meta > span')) == null ? void 0 : _e.text().trim()
        ),
        content: { html: text },
      });
    }
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          ((_f = content.query('.post-meta .meta-time')) == null
            ? void 0
            : _f.attr('title')) ?? void 0
        ),
      },
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
