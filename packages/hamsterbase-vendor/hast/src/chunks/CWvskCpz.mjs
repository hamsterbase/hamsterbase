const rule = {
  parse: ({ content, url, utils }) => {
    const article = content.query('article');
    const title = article?.query('h1')?.text().trim();
    const subtitle = article?.query('.subtitle');
    if (!article || !title || !subtitle) return null;
    const author = subtitle.query('a');
    const name = author?.text().trim();
    const href = author?.attr('href');
    const body = article.clone();
    for (const element of body.queryAll(
      ':scope > h1, .subtitle, .signature, img.header'
    ))
      element.remove();
    return {
      article: {
        pageUrl: url,
        title,
        content: { html: body },
        headerImage: article.query('img.header')?.attr('src') ?? void 0,
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(subtitle.text().match(/\d{4}-\d{2}-\d{2}/)?.[0]),
      },
    };
  },
};

export { rule };
