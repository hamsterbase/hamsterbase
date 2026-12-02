const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('#articleContentId')?.text().trim();
    const body = content.query('#content_views');
    if (!title || !body) return null;
    const profile = content.query('.article-info-box .follow-nickName');
    const name = profile?.text().trim();
    const time = content.query('.article-info-box .time')?.text();
    const html = body.clone();
    for (const element of html.queryAll(
      '.toc, .hljs-button, .hide-preCode-box'
    ))
      element.remove();
    return {
      article: {
        title,
        pageUrl: url,
        ...(name
          ? { author: { name, url: profile?.attr('href') ?? void 0 } }
          : {}),
        date: utils.parseTime(
          time?.match(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/)?.[0]
        ),
        content: { html },
      },
    };
  },
};

export { rule };
