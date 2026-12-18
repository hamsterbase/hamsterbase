const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const title =
      (_a = content.query('#data-contents #title > font')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('#data-contents #post-content');
    if (!title || !body) return null;
    const source = content.query('#data-contents #title a');
    const name =
      source == null
        ? void 0
        : source
            .text()
            .replace(/\(查看原文\)/, '')
            .trim();
    const time =
      (_b = content.query('#small_widgets time')) == null
        ? void 0
        : _b.text().trim();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name
          ? {
              author: {
                name,
                url: (source == null ? void 0 : source.attr('href')) ?? void 0,
              },
            }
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
