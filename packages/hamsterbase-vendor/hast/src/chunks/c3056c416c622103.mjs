const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('.navbar strong')?.text().trim();
    if (!title || !content.query('#posts')) return null;
    const posts = [];
    for (const item of content.queryAll('#posts table[id^="post"]')) {
      const body = item.query('[id^="post_message_"]');
      if (!body) continue;
      const profile = item.query('a.bigusername');
      const name = profile?.text().trim();
      const href = profile?.attr('href');
      const link = item.query('a[id^="postcount"]')?.attr('href');
      const date = item.query(':scope > tbody > tr > td.thead')?.text().trim();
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
