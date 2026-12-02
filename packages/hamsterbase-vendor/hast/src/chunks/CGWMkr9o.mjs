const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('#data-contents #title > font')?.text().trim();
    const body = content.query('#data-contents #post-content');
    if (!title || !body) return null;
    const source = content.query('#data-contents #title a');
    const name = source
      ?.text()
      .replace(/\(查看原文\)/, '')
      .trim();
    const time = content.query('#small_widgets time')?.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name
          ? { author: { name, url: source?.attr('href') ?? void 0 } }
          : {}),
        date: time
          ? {
              ...utils.parseTime(
                time
                  .replace(/\s*年\s*/, '-')
                  .replace(/\s*月\s*/, '-')
                  .replace(/\s*日$/, '')
              ),
              timeString: time,
            }
          : void 0,
        content: { html: body },
      },
    };
  },
};

export { rule };
