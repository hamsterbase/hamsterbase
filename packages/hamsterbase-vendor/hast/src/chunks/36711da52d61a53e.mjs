const rule = {
  parse: ({ content, url }) => {
    const article = content.query('main article');
    const title = article?.query('header h1')?.text().trim();
    if (!article?.query('.page-content') || !title) return null;
    const body = article.clone();
    body.query('header')?.remove();
    return { article: { pageUrl: url, title, content: { html: body } } };
  },
};

export { rule };
