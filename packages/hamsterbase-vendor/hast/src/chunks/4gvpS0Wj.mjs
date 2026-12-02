const rule = {
  parse: ({ content, url, utils }) => {
    const post = content.query('#main article.post');
    const title = post?.query('h1.post-title')?.text().trim();
    const body = post?.query('.post-content');
    if (!title || !body) return null;
    const metadata = post
      .queryAll('.post-meta > li')
      .map((item) => item.text().trim());
    const name = metadata
      .find((text) => text.startsWith('\u4F5C\u8005\uFF1A'))
      ?.slice(3)
      .trim();
    const time = metadata
      .find((text) => text.startsWith('\u65F6\u95F4\uFF1A'))
      ?.slice(3)
      .trim();
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(time),
      },
    };
  },
};

export { rule };
