const rule = {
  parse: ({ content, url }) => {
    var _a, _b;
    const title =
      (_a = content.query(':scope > header h1')) == null
        ? void 0
        : _a.text().replace(/\s+/g, ' ').trim();
    if (!title || !content.query(':scope > ol > li > h2')) return null;
    const name =
      (_b = content.query(':scope > header > div')) == null
        ? void 0
        : _b.text().trim().split('\n')[0].trim();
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
