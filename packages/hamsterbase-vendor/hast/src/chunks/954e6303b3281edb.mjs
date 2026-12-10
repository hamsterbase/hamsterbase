const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('#thread_subject')?.text().trim();
    if (!title) return null;
    const posts = [];
    for (const item of content.queryAll('#postlist > div[id^="post_"]')) {
      const body = item.query('[id^="postmessage_"]');
      if (!body) continue;
      const profile = item.query('.authi a.xw1');
      const name = profile?.text().trim();
      const href = profile?.attr('href');
      const time = item.query('[id^="authorposton"]');
      const date = utils.parseTime(
        time?.query('span[title]')?.attr('title') ??
          time
            ?.text()
            .replace(/^发表于\s*/, '')
            .trim(),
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
    const pageNumber = Number(content.query('.pg strong')?.text().trim());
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
