const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('.content h1')?.text().trim();
    if (!title) return null;
    const entries = [];
    for (const item of content.queryAll('.forumpost')) {
      const body = item.query('.forumPostBody');
      const header = item.query('.forumPostHdr');
      if (!body || !header) continue;
      const text = header.text();
      const number = text.match(/^\s*\((\d+)(?:\.\d+)?\)/)?.[1];
      if (!number) continue;
      const profile = header.query('a[href*="/timeline?"]');
      const name =
        text.match(/\bBy\s+(.+?)\s*\(/)?.[1]?.trim() || profile?.text().trim();
      const href = profile?.attr('href');
      const link = header
        .queryAll('a')
        .find((a) => a.text().trim() === '[source]')
        ?.attr('href');
      const pageUrl = link ? new URL(link, url) : new URL(url);
      pageUrl.searchParams.delete('raw');
      entries.push({
        number,
        parent: text.match(/in reply to\s+(\d+)/)?.[1],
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
            header.query('button[data-content]')?.attr('data-content') ?? void 0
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
