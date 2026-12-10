const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('.article--title')?.text().trim();
    const body = content.query('.article--content');
    if (!title || !body) return null;
    const profile = content.query('.artilce--meta2 .author a');
    const name = profile?.text().trim();
    const html = body.clone();
    for (const element of html.queryAll(
      '.article--bottomActions, .reward, .reward-box'
    ))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name
          ? { author: { name, url: profile?.attr('href') ?? void 0 } }
          : {}),
        date: utils.parseTime(content.query('.artilce--meta2 time')?.text()),
        content: { html },
      },
    };
  },
};

export { rule };
