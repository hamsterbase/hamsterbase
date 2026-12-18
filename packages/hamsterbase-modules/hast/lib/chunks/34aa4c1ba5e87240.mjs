const _siteText = String.fromCodePoint(
  80,
  114,
  111,
  115,
  101,
  77,
  105,
  114,
  114,
  111,
  114
);
function reply(item, utils) {
  var _a, _b;
  const body = item.query(':scope > .reply-content');
  if (!body) return null;
  const name =
    (_a = item.query(':scope > .reply-author .com-author-name')) == null
      ? void 0
      : _a.text().trim();
  const children = item
    .queryAll(':scope > .reply-list > .reply-item')
    .map((child) => reply(child, utils))
    .filter((post) => post !== null);
  return {
    ...(name
      ? {
          author: {
            name,
          },
        }
      : {}),
    date: utils.parseTime(
      (_b = item.query(':scope > .reply-operation .date')) == null
        ? void 0
        : _b.text().trim(),
      'YYYY-MM-DD HH:mm'
    ),
    content: {
      html: body,
    },
    ...(children.length
      ? {
          children,
        }
      : {}),
  };
}
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d;
    const title =
      (_a = content.query('h1.article-title')) == null
        ? void 0
        : _a.text().trim();
    const body = content.query('article .' + _siteText);
    if (!title || !body) return null;
    const author =
      (_b = content.query('.article-widget-head .author-detail')) == null
        ? void 0
        : _b.clone();
    author == null
      ? void 0
      : author
          .queryAll('.planner, .checker, .divider')
          .forEach((node) => node.remove());
    const name = author == null ? void 0 : author.text().trim();
    const posts = content
      .queryAll('.article-comment-block .comment-item')
      .map((item) => reply(item, utils))
      .filter((post) => post !== null);
    return {
      article: {
        title,
        pageUrl: url,
        content: {
          html: body,
        },
        ...(name
          ? {
              author: {
                name,
              },
            }
          : {}),
        date: utils.parseTime(
          ((_c = content.query('.publish-time .date')) == null
            ? void 0
            : _c.text().trim()) ??
            ((_d = content.query('.read-time li')) == null
              ? void 0
              : _d.text().trim())
        ),
      },
      ...(posts.length
        ? {
            discussion: {
              pageUrl: url,
              posts,
            },
          }
        : {}),
    };
  },
};

export { rule };
