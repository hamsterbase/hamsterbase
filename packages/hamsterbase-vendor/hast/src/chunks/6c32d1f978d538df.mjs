const rule = {
  parse: ({ content, url, utils }) => {
    const source = content.query('main');
    const title = source?.query(':scope > div > h1')?.text().trim();
    const time = source?.query(':scope > div > time');
    if (!source || !title || !time) return null;
    const author = content.query('header a[class*="Layout_homeLink"]');
    const body = source.clone();
    body.query(':scope > div > h1')?.parent()?.remove();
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
        date: utils.parseTime(time.attr('datetime') ?? time.text()),
        content: { html: body },
      },
    };
  },
};

export { rule };
