const rule = {
  parse: ({ content, url }) => {
    const body = content.query('.pad > div')?.clone();
    const heading = body?.query(':scope > h1');
    const title = heading?.text().replace(/\s+/g, ' ').trim();
    if (!title || !body) return null;
    const byline = body.query(':scope > h1 + p');
    const name =
      byline && /^\s*[—–-]\s*/.test(byline.text())
        ? byline
            .text()
            .replace(/^\s*[—–-]\s*/, '')
            .trim()
        : void 0;
    if (name) byline.remove();
    heading.remove();
    for (const element of body.queryAll('title')) element.remove();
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
