const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('main h1')?.text().trim();
    const body = content.query('main article [class*="Body_body__"]');
    if (!title || !body) return null;
    const date = content
      .query('[class*="HeroEngineering_date__"]')
      ?.text()
      .replace(/^Published\s*/, '')
      .trim();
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
