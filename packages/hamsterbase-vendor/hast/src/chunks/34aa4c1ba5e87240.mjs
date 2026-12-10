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
  const body = item.query(':scope > .reply-content');
  if (!body) return null;
  const name = item
    .query(':scope > .reply-author .com-author-name')
    ?.text()
    .trim();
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
      item.query(':scope > .reply-operation .date')?.text().trim(),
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
    const title = content.query('h1.article-title')?.text().trim();
    const body = content.query('article .' + _siteText);
    if (!title || !body) return null;
    const author = content
      .query('.article-widget-head .author-detail')
      ?.clone();
    author
      ?.queryAll('.planner, .checker, .divider')
      .forEach((node) => node.remove());
    const name = author?.text().trim();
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
          content.query('.publish-time .date')?.text().trim() ??
            content.query('.read-time li')?.text().trim()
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
