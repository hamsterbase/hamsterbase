const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d, _e;
    const title =
      (_a = content.query('h1.originalPage_title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query(
      '.articlePage_content .public-DraftEditor-content'
    );
    if (!title || !body) return null;
    const profile = content.query('.originalPage_userInfo a.avatar');
    const name =
      (_b = profile == null ? void 0 : profile.query('.avatar_text')) == null
        ? void 0
        : _b.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    const avatarUrl =
      (_c = profile == null ? void 0 : profile.query('img.avatar_img')) == null
        ? void 0
        : _c.attr('src');
    const posts = [];
    for (const item of content.queryAll('.originalPage_comments li.comment')) {
      const text = item.query('.comment_body');
      if (!text) continue;
      const author = item.query('.comment_name a');
      const authorName = author == null ? void 0 : author.text().trim();
      const authorUrl = author == null ? void 0 : author.attr('href');
      posts.push({
        pageUrl: `${url.split('#')[0]}#${item.attr('id')}`,
        ...(authorName
          ? {
              author: {
                name: authorName,
                ...(authorUrl ? { url: new URL(authorUrl, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          (_d = item.query('.comment_name small')) == null
            ? void 0
            : _d
                .text()
                .replace(/^\s*・/, '')
                .trim()
        ),
        content: { html: text },
      });
    }
    return {
      article: {
        title,
        pageUrl: url,
        content: { html: body },
        ...(name
          ? {
              author: {
                name,
                ...(avatarUrl ? { avatarUrl } : {}),
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          ((_e = content.query('.originalPage_userInfo span[title]')) == null
            ? void 0
            : _e.attr('title')) ?? void 0
        ),
      },
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
