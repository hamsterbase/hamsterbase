const rule = {
  parse: ({ content, url, utils }) => {
    var _a;
    const body =
      (_a = content.query('.content .post')) == null ? void 0 : _a.clone();
    const heading = body == null ? void 0 : body.query(':scope > h1');
    const title = heading == null ? void 0 : heading.text().trim();
    if (!title || !body) return null;
    const time = body.query(':scope > .post-date');
    const date = utils.parseTime(time == null ? void 0 : time.text().trim());
    heading.remove();
    time == null ? void 0 : time.remove();
    return { article: { title, pageUrl: url, content: { html: body }, date } };
  },
};

export { rule };
