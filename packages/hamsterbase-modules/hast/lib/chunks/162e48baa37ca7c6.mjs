const rule = {
  parse: ({ content, url }) => {
    var _a;
    const body = (_a = content.query('div.text')) == null ? void 0 : _a.clone();
    const heading = body == null ? void 0 : body.query(':scope > h2');
    const title = heading == null ? void 0 : heading.text().trim();
    if (!body || !title) return null;
    heading.remove();
    return { article: { title, pageUrl: url, content: { html: body } } };
  },
};

export { rule };
