const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1.display-4')?.text().trim();
    const body = content.query('#article');
    if (!title || !body) return null;
    const copyright = content.query('footer p.small.lead')?.text().trim();
    const name = copyright?.replace(/^©\s*\d{4}\s*/, '').trim();
    const date = content.query('h1 + h3 + p.font-italic')?.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        author: name ? { name } : void 0,
        date: utils.parseTime(date),
        content: { html: body },
      },
    };
  },
};

export { rule };
