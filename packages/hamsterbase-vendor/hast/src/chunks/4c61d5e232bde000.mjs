const rule = {
  parse: ({ content, url, utils }) => {
    const body = content.query('main > article')?.clone();
    const title = body?.query('header.header .main h1')?.text().trim();
    if (!title || !body) return null;
    const name = body.query('.site-header h1 strong')?.text().trim();
    const date = utils.parseTime(
      body.query('.metadata time[datetime]')?.attr('datetime') ?? void 0
    );
    for (const element of body.queryAll(
      '.site-header, header.header .main h1, .metadata > p:first-child, aside.trailer'
    ))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date,
      },
    };
  },
};

export { rule };
