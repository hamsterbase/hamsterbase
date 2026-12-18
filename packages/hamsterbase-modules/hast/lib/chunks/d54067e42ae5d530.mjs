const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const title =
      (_a = content.query('.post-page__title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('.post-page__body');
    if (!title || !body) return null;
    const profile = content.query('.post-page__byline');
    const name =
      (_b = profile == null ? void 0 : profile.query('span')) == null
        ? void 0
        : _b.text().trim();
    const primary = {
      pageUrl: new URL(new URL(url).pathname, url).href,
      ...(name
        ? {
            author: {
              name,
              url: (profile == null ? void 0 : profile.attr('href')) ?? void 0,
            },
          }
        : {}),
      date: utils.parseTime(
        (_c = content.query('.post-page__date')) == null
          ? void 0
          : _c
              .text()
              .trim()
              .replace(/^on\s+/, '')
      ),
      content: { html: body },
    };
    const comments = (tree2) => {
      var _a2, _b2;
      const posts = [];
      for (const item of tree2.queryAll(':scope > li')) {
        const comment = item.query(':scope > .comment');
        const html =
          comment == null ? void 0 : comment.query('.comment__content');
        const childTree = item.query(':scope > .comment-tree');
        const children = childTree ? comments(childTree) : [];
        if (!(html == null ? void 0 : html.text().trim())) {
          posts.push(...children);
          continue;
        }
        const user =
          comment == null ? void 0 : comment.query('.user-link__link');
        const username =
          (_a2 = user == null ? void 0 : user.query('.user-link__name')) == null
            ? void 0
            : _a2.text().trim();
        const date = comment == null ? void 0 : comment.query('.footer__date');
        posts.push({
          pageUrl: (date == null ? void 0 : date.attr('href')) ?? void 0,
          ...(username
            ? {
                author: {
                  name: username,
                  url: (user == null ? void 0 : user.attr('href')) ?? void 0,
                },
              }
            : {}),
          date: utils.parseTime(
            (_b2 = date == null ? void 0 : date.attr('title')) == null
              ? void 0
              : _b2.replace(/(\d+)(?:st|nd|rd|th)/, '$1').replace(/[()]/g, '')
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
