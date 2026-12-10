const senderDate = /于\s*(\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})/;
const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1.main-title')?.text().trim();
    const body = content.query('#content-section pre');
    if (!title || !body?.text().trim()) return null;
    const sender = content.query('.subtitle-line .sender');
    const name = sender?.query('a')?.text().trim();
    const date = utils.parseTime(sender?.text().match(senderDate)?.[1]);
    const posts = [];
    for (const item of content.queryAll('.post-list ul.post-items > li')) {
      const link = item.query('a');
      if (!link) continue;
      const href = link.attr('href');
      const author = item.query('a font')?.text().trim();
      const postDate = utils.parseTime(item.query('i')?.text().trim());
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
