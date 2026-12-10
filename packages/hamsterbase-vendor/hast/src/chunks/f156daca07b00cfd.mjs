const rule = {
  parse: ({ content, url, utils }) => {
    const headings = content.queryAll('h1#fit, h1#fit2');
    const body = content.query('article#code')?.clone();
    if (headings.length !== 2 || !body) return null;
    const title = headings
      .map((heading) => {
        const clean = heading.clone();
        for (const cursor of clean.queryAll('.blinking-cursor'))
          cursor.remove();
        return clean.text().trim();
      })
      .join(' ');
    const name = content
      .query('.bylinePaul')
      ?.text()
      .trim()
      .replace(/^BY\s+/i, '');
    const date = content.query('.bylineDate')?.clone();
    for (const label of date?.queryAll('.hide-mobile') ?? []) label.remove();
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
        date: utils.parseTime(date?.text().trim()),
      },
    };
  },
};

export { rule };
