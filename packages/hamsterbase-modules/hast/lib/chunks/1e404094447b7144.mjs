const postId = /^post_(\d+)$/;
function hasContent(element) {
  return (
    !!element &&
    (!!element.text().trim() || !!element.query('img,video,audio,iframe'))
  );
}
function publishTime(element) {
  return (
    (element == null
      ? void 0
      : element
          .text()
          .trim()
          .replace(/^发表于\s*/, '')) || void 0
  );
}
function author(element, url) {
  var _a, _b;
  const profile = element.query('td.postauthor .postinfo > a');
  const name = profile == null ? void 0 : profile.text().trim();
  if (!profile || !name) return void 0;
  const href = profile.attr('href');
  const avatarUrl =
    (_b =
      (_a = element.query('td.postauthor .avatar img')) == null
        ? void 0
        : _a.attr('src')) == null
      ? void 0
      : _b.trim();
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
function parsePost(element, { url, utils }) {
  var _a;
  const id =
    (_a = postId.exec(element.attr('id') ?? '')) == null ? void 0 : _a[1];
  if (!id) return null;
  const body = element.query(`#postmessage_${id}`);
  if (!hasContent(body)) return null;
  const profile = author(element, url);
  const date = utils.parseTime(
    publishTime(element.query(`#authorposton${id}`))
  );
  return {
    pageUrl: `${url}#pid${id}`,
    ...(profile ? { author: profile } : {}),
    ...(date ? { date } : {}),
    content: { html: body },
  };
}
const rule = {
  parse: (context) => {
    var _a;
    const { content, url, utils } = context;
    const title =
      (_a = content.query('#threadtitle h1')) == null
        ? void 0
        : _a.text().trim();
    if (!title) return null;
    const page = new URL(url);
    page.hash = '';
    const posts = [];
    for (const element of content.queryAll('#postlist > div[id^="post_"]')) {
      const post = parsePost(element, { url: page.href, utils });
      if (post) posts.push(post);
    }
    const [topic, ...replies] = posts;
    if (!topic) return null;
    return {
      article: {
        title,
        pageUrl: page.href,
        ...(topic.author ? { author: topic.author } : {}),
        ...(topic.date ? { date: topic.date } : {}),
        content: topic.content,
      },
      ...(replies.length
        ? { discussion: { pageUrl: page.href, title, posts: replies } }
        : {}),
    };
  },
};

export { rule };
