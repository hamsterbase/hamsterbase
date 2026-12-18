const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b;
    const title =
      (_a = content.query('h1')) == null ? void 0 : _a.text().trim();
    const byline = content.query('h1 + p');
    if (!title || !byline) return null;
    const dateText = byline.text().trim();
    const published = utils.parseTime(
      // `May 18th 2022` needs the ordinal removed before dayjs can read it.
      dateText.replace(/(\d+)(?:st|nd|rd|th)\b/i, '$1'),
      'MMMM D YYYY'
    );
    const body = content.clone();
    (_b = body.query('h1 + p')) == null ? void 0 : _b.remove();
    for (const selector of ['#dark-button', 'nav', 'h1', 'footer', 'iframe'])
      for (const element of body.queryAll(selector)) element.remove();
    return {
      article: {
        pageUrl: url,
        title,
        content: { html: body },
        ...(published ? { date: { ...published, timeString: dateText } } : {}),
      },
    };
  },
};

export { rule };
