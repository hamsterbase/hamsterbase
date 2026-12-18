const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const headings = content.queryAll('h1#fit, h1#fit2');
    const body =
      (_a = content.query('article#code')) == null ? void 0 : _a.clone();
    if (headings.length !== 2 || !body) return null;
    const title = headings
      .map((heading) => {
        const clean = heading.clone();
        for (const cursor of clean.queryAll('.blinking-cursor'))
          cursor.remove();
        return clean.text().trim();
      })
      .join(' ');
    const name =
      (_b = content.query('.bylinePaul')) == null
        ? void 0
        : _b
            .text()
            .trim()
            .replace(/^BY\s+/i, '');
    const date =
      (_c = content.query('.bylineDate')) == null ? void 0 : _c.clone();
    for (const label of (date == null
      ? void 0
      : date.queryAll('.hide-mobile')) ?? [])
      label.remove();
    for (const control of body.queryAll('.innershare, .banner-container'))
      control.remove();
    for (const output of body.queryAll('.learninal, pre')) {
      if (!output.text().trim()) output.remove();
    }
    return {
      article: {
        pageUrl: url,
        title,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(date == null ? void 0 : date.text().trim()),
      },
    };
  },
};

export { rule };
