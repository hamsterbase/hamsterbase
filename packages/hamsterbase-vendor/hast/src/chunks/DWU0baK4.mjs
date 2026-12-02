const _siteText = String.fromCodePoint(
  115,
  115,
  112,
  97,
  105,
  46,
  99,
  111,
  109
);
const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('#article-title')?.text().trim();
    const body = content.query('.article-body .wangEditor-txt');
    if (!title || !body) return null;
    const profile = content.query('.article-header .nickname')?.parent();
    const name = profile?.text().trim();
    const html = body.clone();
    for (const paragraph of html.queryAll(':scope > p').reverse()) {
      if (
        paragraph.text().trim().startsWith('>') &&
        paragraph.query('a[href^="https://' + _siteText + '/"]')
      )
        paragraph.remove();
      else break;
    }
    return {
      article: {
        title,
        pageUrl: url,
        ...(name
          ? {
              author: {
                name,
                url: profile?.attr('href') ?? void 0,
              },
            }
          : {}),
        date: utils.parseTime(
          content.query('.article-header .timer')?.text().trim()
        ),
        content: {
          html,
        },
      },
    };
  },
};

export { rule };
