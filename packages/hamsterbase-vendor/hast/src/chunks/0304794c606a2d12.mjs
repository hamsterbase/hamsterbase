const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('.post-header__title')?.text().trim();
    const body = content.query('.post-content');
    if (!title || !body) return null;
    const name = content.query('.post-author__name')?.text().trim();
    const date = content.query('.post-header__date')?.text().trim();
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
