const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d, _e, _f, _g;
    const title =
      (_a = content.query('.content h1')) == null ? void 0 : _a.text().trim();
    if (!title) return null;
    const entries = [];
    for (const item of content.queryAll('.forumpost')) {
      const body = item.query('.forumPostBody');
      const header = item.query('.forumPostHdr');
      if (!body || !header) continue;
      const text = header.text();
      const number =
        (_b = text.match(/^\s*\((\d+)(?:\.\d+)?\)/)) == null ? void 0 : _b[1];
      if (!number) continue;
      const profile = header.query('a[href*="/timeline?"]');
      const name =
        ((_d =
          (_c = text.match(/\bBy\s+(.+?)\s*\(/)) == null ? void 0 : _c[1]) ==
        null
          ? void 0
          : _d.trim()) || (profile == null ? void 0 : profile.text().trim());
      const href = profile == null ? void 0 : profile.attr('href');
      const link =
        (_e = header
          .queryAll('a')
          .find((a) => a.text().trim() === '[source]')) == null
          ? void 0
          : _e.attr('href');
      const pageUrl = link ? new URL(link, url) : new URL(url);
      pageUrl.searchParams.delete('raw');
      entries.push({
        number,
        parent:
          (_f = text.match(/in reply to\s+(\d+)/)) == null ? void 0 : _f[1],
        post: {
          pageUrl: pageUrl.href,
          ...(name
            ? {
                author: {
                  name,
                  ...(href ? { url: new URL(href, url).href } : {}),
                },
              }
            : {}),
          date: utils.parseTime(
            ((_g = header.query('button[data-content]')) == null
              ? void 0
              : _g.attr('data-content')) ?? void 0
          ),
          content: { html: body },
        },
      });
    }
    const posts = [];
    const seen = /* @__PURE__ */ new Map();
    for (const entry of entries) {
      const parent = entry.parent ? seen.get(entry.parent) : void 0;
      if (parent) (parent.children ??= []).push(entry.post);
      else posts.push(entry.post);
      seen.set(entry.number, entry.post);
    }
    return posts.length ? { discussion: { title, pageUrl: url, posts } } : null;
  },
};

export { rule };
