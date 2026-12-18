const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const header = content.query('#title-block-header');
    const title =
      (_a = header == null ? void 0 : header.query('h1.title')) == null
        ? void 0
        : _a.text().trim();
    if (!header || !title) return null;
    const body = header.parent().clone();
    const articleTags = /* @__PURE__ */ new Set([
      'p',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ul',
      'ol',
      'blockquote',
      'pre',
      'figure',
      'table',
      'hr',
    ]);
    for (const child of body.queryAll(':scope > *')) {
      if (!articleTags.has(child.nodeName.toLowerCase())) child.remove();
    }
    const published =
      (_b = header.query('.article-publish-time')) == null
        ? void 0
        : _b
            .text()
            .replace(/^发布于\s*/, '')
            .trim();
    const normalized =
      published == null
        ? void 0
        : published.replace(
            /(\d{4})\s*年\s*(\d+)\s*月\s*(\d+)\s*日/,
            '$1-$2-$3'
          );
    const date = utils.parseTime(normalized);
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(date ? { date: { ...date, timeString: published } } : {}),
      },
    };
  },
};

export { rule };
