const rule = {
  parse: ({ content, url }) => {
    const page = content.query('#container .content.body');
    const title = page?.query('h1.title')?.text().trim();
    const body = page?.query(':scope > div > .region')?.clone();
    if (!title || !body) return null;
    for (const link of body.queryAll('.sect-links')) link.remove();
    return { article: { pageUrl: url, title, content: { html: body } } };
  },
};

export { rule };
