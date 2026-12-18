const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d;
    const body =
      (_a = content.query('main > article')) == null ? void 0 : _a.clone();
    const title =
      (_b = body == null ? void 0 : body.query('header.header .main h1')) ==
      null
        ? void 0
        : _b.text().trim();
    if (!title || !body) return null;
    const name =
      (_c = body.query('.site-header h1 strong')) == null
        ? void 0
        : _c.text().trim();
    const date = utils.parseTime(
      ((_d = body.query('.metadata time[datetime]')) == null
        ? void 0
        : _d.attr('datetime')) ?? void 0
    );
    for (const element of body.queryAll(
      '.site-header, header.header .main h1, .metadata > p:first-child, aside.trailer'
    ))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date,
      },
    };
  },
};

export { rule };
