const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const body =
      (_a = content.query('#main_content > article')) == null
        ? void 0
        : _a.clone();
    const heading = body == null ? void 0 : body.query(':scope > h2');
    const title = heading == null ? void 0 : heading.text().trim();
    const time = body == null ? void 0 : body.query(':scope > time.by-line');
    if (!title || !body || !time) return null;
    const date = utils.parseTime(time.attr('datetime') ?? time.text().trim());
    const name =
      (_b = content.query('footer b')) == null ? void 0 : _b.text().trim();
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
