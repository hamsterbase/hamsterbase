const rule = {
  parse: ({ content, url, utils }) => {
    const body = content.query('#main_content > article')?.clone();
    const heading = body?.query(':scope > h2');
    const title = heading?.text().trim();
    const time = body?.query(':scope > time.by-line');
    if (!title || !body || !time) return null;
    const date = utils.parseTime(time.attr('datetime') ?? time.text().trim());
    const name = content.query('footer b')?.text().trim();
    heading.remove();
    time.remove();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        date,
        ...(name ? { author: { name } } : {}),
      },
    };
  },
};

export { rule };
