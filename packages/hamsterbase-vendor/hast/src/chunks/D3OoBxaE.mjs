const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('main h1')?.text().trim();
    const body = content.query(
      'article[class*="contentfulRichText_richText__"]'
    );
    if (!title || !body) return null;
    const name = content
      .parent()
      ?.query('meta[name="author"]')
      ?.attr('content');
    const date = content.query('main time[datetime]')?.attr('datetime');
    return {
      article: {
        title,
        pageUrl: url,
        author: name ? { name } : void 0,
        date: utils.parseTime(date ?? void 0),
        content: { html: body },
      },
    };
  },
};

export { rule };
