const rule = {
  parse: ({ content, url }) => {
    const path = new URL(url).pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
    const source = content.query('article.markdown-body');
    if (!path || !source) return null;
    const body = source.clone();
    for (const control of body.queryAll('.anchor, clipboard-copy, button'))
      control.remove();
    return {
      article: {
        title: `${path[1]}/${path[2]}`,
        pageUrl: url,
        content: { html: body },
      },
    };
  },
};

export { rule };
