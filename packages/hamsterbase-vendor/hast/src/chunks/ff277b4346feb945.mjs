const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('article.post h1.post-title')?.text().trim();
    const body = content.query('article.post .post-content');
    if (!title || !body) return null;
    const credit = content
      .queryAll('.post-copyright .copyright-item')
      .find((item) => item.query('.item-title')?.text().trim() === 'Author');
    const name = credit?.query('.item-content')?.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          content.query('.post-header .post-time')?.text().trim()
        ),
      },
    };
  },
};

export { rule };
