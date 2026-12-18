const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('#thread_subject')) == null
        ? void 0
        : _a.text().trim();
    if (!title) return null;
    const posts = [];
    for (const item of content.queryAll('#postlist > div[id^="post_"]')) {
      const body = item.query('[id^="postmessage_"]');
      if (!body) continue;
      const profile = item.query('.authi a.xw1');
      const name = profile == null ? void 0 : profile.text().trim();
      const href = profile == null ? void 0 : profile.attr('href');
      const time = item.query('[id^="authorposton"]');
      const date = utils.parseTime(
        ((_b = time == null ? void 0 : time.query('span[title]')) == null
          ? void 0
          : _b.attr('title')) ??
          (time == null
            ? void 0
            : time
                .text()
                .replace(/^发表于\s*/, '')
                .trim()),
        'YYYY-M-D HH:mm'
      );
      posts.push({
        pageUrl: `${url.split('#')[0]}#${item.attr('id')}`,
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        ...(date ? { date } : {}),
        content: { html: body },
      });
    }
    const pageNumber = Number(
      (_c = content.query('.pg strong')) == null ? void 0 : _c.text().trim()
    );
    return posts.length
      ? {
          discussion: {
            title,
            pageUrl: url,
            ...(Number.isInteger(pageNumber) && pageNumber > 0
              ? { pageNumber }
              : {}),
            posts,
          },
        }
      : null;
  },
};

export { rule };
