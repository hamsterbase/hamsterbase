const rule = {
  parse: ({ content, url, utils }) => {
    const page = content.query('main#content');
    const title = page?.query(':scope > header h1')?.text().trim();
    const body = page?.query(':scope > section');
    if (!title || !body) return null;
    const name = page.query('header .author')?.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(page.query('header .created')?.text().trim()),
      },
    };
  },
};

export { rule };
