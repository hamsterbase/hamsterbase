const rule = {
  parse: ({ content, url, utils }) => {
    const article = content.query('article');
    const title = article?.query('.pw-post-title')?.text().trim();
    const body = article?.query('section > div');
    if (!title || !body?.query('.pw-post-body-paragraph')) return null;
    const root = content.parent() ?? content;
    const name = root.query('meta[name="author"]')?.attr('content');
    const published = article
      ?.queryAll('.speechify-ignore span')
      .map((element) => element.text().trim())
      .find((value) => /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(value));
    const html = body.clone();
    for (const element of html.queryAll(':scope > div')) {
      if (!element.query('[data-selectable-paragraph], figure, pre'))
        element.remove();
    }
    for (const element of html.queryAll('.pw-post-title, .speechify-ignore'))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name
          ? {
              author: {
                name,
                url:
                  root
                    .query('meta[property="article:author"]')
                    ?.attr('content') ?? void 0,
              },
            }
          : {}),
        date: utils.parseTime(
          published ??
            root
              .query('meta[property="article:published_time"]')
              ?.attr('content') ??
            void 0
        ),
        content: { html },
      },
    };
  },
};

export { rule };
