const rule = {
  parse: ({ content, url }) => {
    const body = content.query('div.text')?.clone();
    const heading = body?.query(':scope > h2');
    const title = heading?.text().trim();
    if (!body || !title) return null;
    heading.remove();
    return { article: { title, pageUrl: url, content: { html: body } } };
  },
};

export { rule };
