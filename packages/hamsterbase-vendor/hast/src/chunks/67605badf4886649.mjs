function comments({ content, url, utils }) {
  const parse = (card) => {
    const body = card.query(':scope > .vh > .vcontent');
    if (!body) return null;
    const profile = card.query(':scope > .vh > .vhead .vnick');
    const name = profile?.text().trim();
    const href = profile?.attr('href');
    const avatarUrl = card.query(':scope > .vimg')?.attr('src');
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
        card.query(':scope > .vh > .vmeta .vtime')?.text().trim()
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
    const { content, url, utils } = context;
    const title = content.query('#post-title')?.text().trim();
    const body = content.query('article#post #post-content');
    if (!title || !body) return null;
    const name = content.query('.author-info__name')?.text().trim();
    const posts = comments(context);
    return {
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
      article: {
        title,
        pageUrl: url,
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          content.query('time.post-meta__date')?.text().trim()
        ),
        content: { html: body },
      },
    };
  },
};

export { rule };
