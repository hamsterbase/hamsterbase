const rule = {
  parse: ({ content, url, utils }) => {
    const title = content.query('.post-page__title')?.text().trim();
    const body = content.query('.post-page__body');
    if (!title || !body) return null;
    const profile = content.query('.post-page__byline');
    const name = profile?.query('span')?.text().trim();
    const primary = {
      pageUrl: new URL(new URL(url).pathname, url).href,
      ...(name
        ? { author: { name, url: profile?.attr('href') ?? void 0 } }
        : {}),
      date: utils.parseTime(
        content
          .query('.post-page__date')
          ?.text()
          .trim()
          .replace(/^on\s+/, '')
      ),
      content: { html: body },
    };
    const comments = (tree2) => {
      const posts = [];
      for (const item of tree2.queryAll(':scope > li')) {
        const comment = item.query(':scope > .comment');
        const html = comment?.query('.comment__content');
        const childTree = item.query(':scope > .comment-tree');
        const children = childTree ? comments(childTree) : [];
        if (!html?.text().trim()) {
          posts.push(...children);
          continue;
        }
        const user = comment?.query('.user-link__link');
        const username = user?.query('.user-link__name')?.text().trim();
        const date = comment?.query('.footer__date');
        posts.push({
          pageUrl: date?.attr('href') ?? void 0,
          ...(username
            ? {
                author: {
                  name: username,
                  url: user?.attr('href') ?? void 0,
                },
              }
            : {}),
          date: utils.parseTime(
            date
              ?.attr('title')
              ?.replace(/(\d+)(?:st|nd|rd|th)/, '$1')
              .replace(/[()]/g, '')
          ),
          content: { html },
          ...(children.length ? { children } : {}),
        });
      }
      return posts;
    };
    const tree = content.query('.comment-tree--level-1');
    if (tree) primary.children = comments(tree);
    return { discussion: { title, pageUrl: url, posts: [primary] } };
  },
};

export { rule };
