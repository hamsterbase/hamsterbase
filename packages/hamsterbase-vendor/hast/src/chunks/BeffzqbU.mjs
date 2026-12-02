const postId = /^post_(\d+)$/;
function hasContent(element) {
  return (
    !!element &&
    (!!element.text().trim() || !!element.query('img,video,audio,iframe'))
  );
}
function publishTime(element) {
  return (
    element
      ?.text()
      .trim()
      .replace(/^发表于\s*/, '') || void 0
  );
}
function author(element, url) {
  const profile = element.query('td.postauthor .postinfo > a');
  const name = profile?.text().trim();
  if (!profile || !name) return void 0;
  const href = profile.attr('href');
  const avatarUrl = element
    .query('td.postauthor .avatar img')
    ?.attr('src')
    ?.trim();
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
function parsePost(element, { url, utils }) {
  const id = postId.exec(element.attr('id') ?? '')?.[1];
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
    const { content, url, utils } = context;
    const title = content.query('#threadtitle h1')?.text().trim();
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
