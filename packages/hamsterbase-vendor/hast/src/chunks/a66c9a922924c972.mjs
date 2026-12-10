const rule = {
  parse: ({ content, url }) => {
    const title = content
      .query(':scope > header h1')
      ?.text()
      .replace(/\s+/g, ' ')
      .trim();
    if (!title || !content.query(':scope > ol > li > h2')) return null;
    const name = content
      .query(':scope > header > div')
      ?.text()
      .trim()
      .split('\n')[0]
      .trim();
    const body = content.clone();
    for (const element of body.queryAll(':scope > header, :scope > footer'))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
      },
    };
  },
};

export { rule };
