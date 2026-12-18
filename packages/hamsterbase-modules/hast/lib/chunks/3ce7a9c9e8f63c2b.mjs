const _siteText = String.fromCodePoint(97, 105, 116, 117, 116, 115);
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('h1.gb-headline')) == null
        ? void 0
        : _a.text().trim();
    const body =
      (_b = content.query('article.post .entry-content')) == null
        ? void 0
        : _b.clone();
    if (!title || !body) return null;
    for (const control of body.queryAll(
      '.copy-the-code-button, #ez-toc-container'
    ))
      control.remove();
    for (const block of body.queryAll(':scope > div')) {
      if (block.query('a[href*="' + _siteText + '.ck.page"]')) block.remove();
    }
    const author = content.query('.saboxplugin-authorname a');
    const name = author == null ? void 0 : author.text().trim();
    const href = author == null ? void 0 : author.attr('href');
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
          ((_c = content.query('time.entry-date')) == null
            ? void 0
            : _c.attr('datetime')) ?? void 0
        ),
      },
    };
  },
};

export { rule };
