const rule = {
  parse: ({ content, url }) => {
    const body = content.query('main.page .theme-default-content')?.clone();
    if (!body) return null;
    for (const anchor of body.queryAll('a.header-anchor')) anchor.remove();
    const heading = body.query(':scope > h1');
    const title = heading?.text().trim();
    if (!title) return null;
    heading.remove();
    return { article: { title, pageUrl: url, content: { html: body } } };
  },
};

export { rule };
