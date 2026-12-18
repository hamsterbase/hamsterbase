function comments(container, url, utils) {
  var _a;
  const posts = [];
  for (const item of container.queryAll('.commentUnit.font-size-14')) {
    const body = item.query('.parsedText');
    if (!body) continue;
    const profile = item.query('a.d-uname');
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    posts.push({
      ...(name
        ? {
            author: { name, ...(href ? { url: new URL(href, url).href } : {}) },
          }
        : {}),
      date: utils.parseTime(
        (_a = item.query('.handle-bar span.text-secondary')) == null
          ? void 0
          : _a.text().trim()
      ),
      content: { html: body },
    });
  }
  return posts;
}
function post(body, url, utils) {
  var _a, _b;
  const container = body.parent();
  const profile = container.query('.information a[href*="/u/"]');
  const name =
    (_a = profile == null ? void 0 : profile.query('strong')) == null
      ? void 0
      : _a.text().trim();
  const href = profile == null ? void 0 : profile.attr('href');
  const commentContainer = (container.attr('class') ?? '')
    .split(/\s+/)
    .includes('commentUnit')
    ? container.parent()
    : container;
  const children = comments(commentContainer, url, utils);
  return {
    pageUrl: `${url.split('/a-')[0].split('#')[0]}#${body.attr('id')}`,
    ...(name
      ? { author: { name, ...(href ? { url: new URL(href, url).href } : {}) } }
      : {}),
    date: utils.parseTime(
      ((_b = container.query('.information time')) == null
        ? void 0
        : _b.attr('datetime')) ?? void 0
    ),
    content: { html: body },
    ...(children.length ? { children } : {}),
  };
}
const rule = {
  parse: ({ content, url, utils }) => {
    var _a;
    const title =
      (_a = content.query('#questionMain h1')) == null
        ? void 0
        : _a.text().trim();
    const bodies = content.queryAll('#questionMain article.article-content');
    if (!title || !bodies.length) return null;
    return {
      discussion: {
        title,
        pageUrl: url,
        posts: bodies.map((body) => post(body, url, utils)),
      },
    };
  },
};

export { rule };
