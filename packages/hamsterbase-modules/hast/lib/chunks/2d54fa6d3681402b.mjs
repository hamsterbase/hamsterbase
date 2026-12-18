const rule = {
  parse: ({ content, url }) => {
    const body = content.clone();
    const heading = body.query(':scope > strong');
    const title = heading == null ? void 0 : heading.text().trim();
    if (!title || !body.query(':scope > p')) return null;
    for (const child of body.queryAll(':scope > *')) {
      if (child.nodeName.toLowerCase() === 'strong') break;
      child.remove();
    }
    heading.remove();
    for (const navigation of body.queryAll(':scope > .np')) navigation.remove();
    return { article: { title, pageUrl: url, content: { html: body } } };
  },
};

export { rule };
