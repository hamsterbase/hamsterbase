function comments({ content, url, utils }) {
  const parse = (card) => {
    var _a, _b;
    const body = card.query(':scope > .vh > .vcontent');
    if (!body) return null;
    const profile = card.query(':scope > .vh > .vhead .vnick');
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    const avatarUrl =
      (_a = card.query(':scope > .vimg')) == null ? void 0 : _a.attr('src');
    const id = card.attr('id');
    const children = card
      .queryAll(':scope > .vh > .vquote > .vcard')
      .map(parse)
      .filter((post) => !!post);
    return {
      ...(id ? { pageUrl: `${url}#${id}` } : {}),
      ...(name
        ? {
            author: {
              name,
              ...(href ? { url: new URL(href, url).href } : {}),
              ...(avatarUrl ? { avatarUrl } : {}),
            },
          }
        : {}),
      date: utils.parseTime(
        (_b = card.query(':scope > .vh > .vmeta .vtime')) == null
          ? void 0
          : _b.text().trim()
      ),
      content: { html: body },
      ...(children.length ? { children } : {}),
    };
  };
  return content
    .queryAll('#vcomment .vcard')
    .filter((card) => {
      for (let parent = card.parent(); parent; parent = parent.parent()) {
        if ((parent.attr('class') ?? '').split(/\s+/).includes('vcard'))
          return false;
      }
      return true;
    })
    .map(parse)
    .filter((post) => !!post);
}

const rule = {
  parse: (context) => {
    var _a, _b, _c;
    const { content, url, utils } = context;
    const title =
      (_a = content.query('#post-title')) == null ? void 0 : _a.text().trim();
    const body = content.query('article#post #post-content');
    if (!title || !body) return null;
    const name =
      (_b = content.query('.author-info__name')) == null
        ? void 0
        : _b.text().trim();
    const posts = comments(context);
    return {
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
      article: {
        title,
        pageUrl: url,
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          (_c = content.query('time.post-meta__date')) == null
            ? void 0
            : _c.text().trim()
        ),
        content: { html: body },
      },
    };
  },
};

export { rule };
