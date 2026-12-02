const _siteText = String.fromCodePoint(97, 105, 116, 117, 116, 115);
const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('h1.gb-headline')?.text().trim();
    const body = content.query('article.post .entry-content')?.clone();
    if (!title || !body) return null;
    for (const control of body.queryAll(
      '.copy-the-code-button, #ez-toc-container'
    ))
      control.remove();
    for (const block of body.queryAll(':scope > div')) {
      if (block.query('a[href*="' + _siteText + '.ck.page"]')) block.remove();
    }
    const author = content.query('.saboxplugin-authorname a');
    const name = author?.text().trim();
    const href = author?.attr('href');
    return {
      article: {
        pageUrl: url,
        title,
        content: {
          html: body,
        },
        ...(name
          ? {
              author: {
                name,
                ...(href
                  ? {
                      url: new URL(href, url).href,
                    }
                  : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          content.query('time.entry-date')?.attr('datetime') ?? void 0
        ),
      },
    };
  },
};

export { rule };
