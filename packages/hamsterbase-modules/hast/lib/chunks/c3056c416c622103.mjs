const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('.navbar strong')) == null
        ? void 0
        : _a.text().trim();
    if (!title || !content.query('#posts')) return null;
    const posts = [];
    for (const item of content.queryAll('#posts table[id^="post"]')) {
      const body = item.query('[id^="post_message_"]');
      if (!body) continue;
      const profile = item.query('a.bigusername');
      const name = profile == null ? void 0 : profile.text().trim();
      const href = profile == null ? void 0 : profile.attr('href');
      const link =
        (_b = item.query('a[id^="postcount"]')) == null
          ? void 0
          : _b.attr('href');
      const date =
        (_c = item.query(':scope > tbody > tr > td.thead')) == null
          ? void 0
          : _c.text().trim();
      posts.push({
        ...(link ? { pageUrl: new URL(link, url).href } : {}),
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(date, 'MM-DD-YYYY, hh:mm A'),
        content: { html: body },
      });
    }
    return posts.length ? { discussion: { title, pageUrl: url, posts } } : null;
  },
};

export { rule };
