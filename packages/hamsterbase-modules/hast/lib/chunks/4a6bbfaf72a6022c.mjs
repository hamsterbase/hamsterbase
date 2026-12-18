const rule = {
  parse: ({ content, url }) => {
    var _a;
    const body =
      (_a = content.query('div.Section1')) == null ? void 0 : _a.clone();
    const heading = body == null ? void 0 : body.query(':scope > p.centerbold');
    const title =
      heading == null ? void 0 : heading.text().replace(/\s+/g, ' ').trim();
    if (!body || !title) return null;
    const byline = body
      .queryAll(':scope > p.MsoNormal')
      .find((item) => /<[^>]+\bat\b[^>]+>/.test(item.text()));
    const name = byline == null ? void 0 : byline.text().split('<')[0].trim();
    heading.remove();
    byline == null ? void 0 : byline.remove();
    for (const paragraph of body.queryAll('p.body, p.MsoNormal')) {
      if (
        !paragraph.text().trim() &&
        !paragraph.query('img, svg, video, audio, iframe, object, embed')
      )
        paragraph.remove();
    }
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
      },
    };
  },
};

export { rule };
