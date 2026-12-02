const rule = {
  parse: ({ content, url, utils }) => {
    const source = content.query('main article > content');
    const title = source?.query('h1')?.text().trim();
    if (!source || !title) return null;
    const time = source.query('time');
    const author = content.query('nav .header a.internal-link');
    const body = source.clone();
    body.query('h1')?.remove();
    body.query('time')?.parent()?.remove();
    return {
      article: {
        title,
        pageUrl: url,
        author: author
          ? {
              name: author.text().trim(),
              url: author.attr('href') ?? void 0,
            }
          : void 0,
        date: utils.parseTime(time?.attr('datetime') ?? time?.text()),
        content: { html: body },
      },
    };
  },
};

export { rule };
