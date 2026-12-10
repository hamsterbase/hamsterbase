const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('main section h1')?.text().trim();
    const body = content.query('main section article.prose')?.clone();
    if (!title || !body) return null;
    const date = content
      .query('main section h1 + div p')
      ?.text()
      .replace(/\s*\([^)]*\)\s*$/, '')
      .trim();
    for (const element of body.queryAll('div.group > div.absolute'))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        date: utils.parseTime(date ?? void 0),
        content: { html: body },
      },
    };
  },
};

export { rule };
