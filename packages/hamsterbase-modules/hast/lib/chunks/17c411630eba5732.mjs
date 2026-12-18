function commentPost(element, url) {
  var _a, _b;
  const body =
    element.query('.comment-main > .content') ?? element.query('.content');
  if (!body || (!body.text().trim() && !body.query('img,video,audio,iframe')))
    return null;
  const profile = element.query('a.username[href], a.user-link[href]');
  const name =
    (_a = element.query('.user-box .name')) == null ? void 0 : _a.text().trim();
  const href = profile == null ? void 0 : profile.attr('href');
  const avatarUrl =
    (_b = element.query('img.avatar')) == null ? void 0 : _b.attr('src');
  const time = element.query('time[datetime]');
  const timestamp = Number(time == null ? void 0 : time.attr('datetime'));
  return {
    ...(name
      ? {
          author: {
            name,
            ...(href ? { url: new URL(href, url).href } : {}),
            ...(avatarUrl ? { avatarUrl } : {}),
          },
        }
      : {}),
    ...(time
      ? {
          date: {
            timeString: time.text().trim(),
            ...(Number.isFinite(timestamp) ? { timestamp } : {}),
          },
        }
      : {}),
    content: { html: body },
  };
}
const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    if (!content.query('.article-title') || !content.query('.article-content'))
      return null;
    const author = content.query('.author-info-box');
    const title = content.query('.article-title').text().trim();
    const container =
      content.query('[data-jj-helper="comment-container"]') ??
      content.query('.comment-list-box');
    const posts =
      (container == null
        ? void 0
        : container
            .queryAll('[data-jj-helper-comment-id]')
            .map((element) => commentPost(element, url))
            .filter((post) => !!post)) ?? [];
    return {
      article: {
        author: {
          name:
            ((_a = author == null ? void 0 : author.query('.name')) == null
              ? void 0
              : _a.text()) ?? '',
        },
        date: utils.parseTime(
          ((_c =
            (_b = author == null ? void 0 : author.query('.meta-box')) == null
              ? void 0
              : _b.query('time')) == null
            ? void 0
            : _c.attr('datetime')) ?? void 0
        ),
        title,
        content: {
          html: content.query('.article-content'),
        },
      },
      ...(posts.length ? { discussion: { pageUrl: url, title, posts } } : {}),
    };
  },
};

export { rule };
