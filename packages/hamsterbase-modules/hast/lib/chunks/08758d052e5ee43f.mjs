const senderDate = /于\s*(\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})/;
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d, _e;
    const title =
      (_a = content.query('h1.main-title')) == null ? void 0 : _a.text().trim();
    const body = content.query('#content-section pre');
    if (!title || !(body == null ? void 0 : body.text().trim())) return null;
    const sender = content.query('.subtitle-line .sender');
    const name =
      (_b = sender == null ? void 0 : sender.query('a')) == null
        ? void 0
        : _b.text().trim();
    const date = utils.parseTime(
      (_c = sender == null ? void 0 : sender.text().match(senderDate)) == null
        ? void 0
        : _c[1]
    );
    const posts = [];
    for (const item of content.queryAll('.post-list ul.post-items > li')) {
      const link = item.query('a');
      if (!link) continue;
      const href = link.attr('href');
      const author =
        (_d = item.query('a font')) == null ? void 0 : _d.text().trim();
      const postDate = utils.parseTime(
        (_e = item.query('i')) == null ? void 0 : _e.text().trim()
      );
      posts.push({
        ...(href ? { pageUrl: new URL(href, url).href } : {}),
        ...(author ? { author: { name: author } } : {}),
        ...(postDate ? { date: postDate } : {}),
        content: { html: link },
      });
    }
    return {
      article: {
        title,
        pageUrl: url,
        ...(name ? { author: { name } } : {}),
        ...(date ? { date } : {}),
        content: { html: body },
      },
      ...(posts.length ? { discussion: { pageUrl: url, title, posts } } : {}),
    };
  },
};

export { rule };
