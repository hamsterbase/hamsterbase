function commentPost(element, url) {
  const body =
    element.query('.comment-main > .content') ?? element.query('.content');
  if (!body || (!body.text().trim() && !body.query('img,video,audio,iframe')))
    return null;
  const profile = element.query('a.username[href], a.user-link[href]');
  const name = element.query('.user-box .name')?.text().trim();
  const href = profile?.attr('href');
  const avatarUrl = element.query('img.avatar')?.attr('src');
  const time = element.query('time[datetime]');
  const timestamp = Number(time?.attr('datetime'));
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
    if (!content.query('.article-title') || !content.query('.article-content'))
      return null;
    const author = content.query('.author-info-box');
    const title = content.query('.article-title').text().trim();
    const container =
      content.query('[data-jj-helper="comment-container"]') ??
      content.query('.comment-list-box');
    const posts =
      container
        ?.queryAll('[data-jj-helper-comment-id]')
        .map((element) => commentPost(element, url))
        .filter((post) => !!post) ?? [];
    return {
      article: {
        author: {
          name: author?.query('.name')?.text() ?? '',
        },
        date: utils.parseTime(
          author?.query('.meta-box')?.query('time')?.attr('datetime') ?? void 0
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
