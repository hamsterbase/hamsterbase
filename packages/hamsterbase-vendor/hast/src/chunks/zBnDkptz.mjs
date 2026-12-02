const rule = {
  parse: ({ content, url, utils }) => {
    const body = content.query('.content .post')?.clone();
    const heading = body?.query(':scope > h1');
    const title = heading?.text().trim();
    if (!title || !body) return null;
    const time = body.query(':scope > .post-date');
    const date = utils.parseTime(time?.text().trim());
    heading.remove();
    time?.remove();
    return { article: { title, pageUrl: url, content: { html: body }, date } };
  },
};

export { rule };
