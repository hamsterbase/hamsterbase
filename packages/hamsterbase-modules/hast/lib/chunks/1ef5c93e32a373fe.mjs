function backgroundAvatar(element) {
  var _a;
  const style = (element == null ? void 0 : element.attr('style')) ?? '';
  const match = /background-image\s*:\s*url\(\s*(['"]?)(.*?)\1\s*\)/i.exec(
    style
  );
  return (
    ((_a = match == null ? void 0 : match[2]) == null ? void 0 : _a.trim()) ||
    void 0
  );
}
function avatarUrl(element) {
  var _a, _b;
  if (!element) return void 0;
  return (
    ((_b = (_a = element.query('img')) == null ? void 0 : _a.attr('src')) ==
    null
      ? void 0
      : _b.trim()) ||
    backgroundAvatar(element) ||
    backgroundAvatar(element.parent())
  );
}
function author(element, nameSelector, url) {
  var _a;
  const name =
    (_a = element.query(nameSelector)) == null ? void 0 : _a.text().trim();
  if (!name) return void 0;
  const profile =
    element.query('a.avatar[href]') ?? element.query('a[href*="/users/"]');
  const href = profile == null ? void 0 : profile.attr('href');
  const avatar = avatarUrl(profile);
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatar ? { avatarUrl: avatar } : {}),
  };
}
function hotReplies(element) {
  const posts = [];
  for (const item of element.queryAll('.hot-replies .hot-reply')) {
    if (!item.query('.primary') || !/[:：]/.test(item.text())) continue;
    posts.push({ content: { html: item } });
  }
  return posts;
}
function comment(element, { url, utils }) {
  var _a, _b;
  const body = element.query('.body');
  const profile = author(element, '.info .username', url);
  if (!body) return null;
  const content = body.clone();
  (_a = content.query('.hot-replies')) == null ? void 0 : _a.remove();
  if (!content.text().trim() && !content.query('img,video,audio,iframe'))
    return null;
  const children = hotReplies(body);
  return {
    ...(profile ? { author: profile } : {}),
    date: utils.parseTime(
      (_b = element.query('.info .time')) == null ? void 0 : _b.text()
    ),
    content: { html: content },
    ...(children.length ? { children } : {}),
  };
}
const rule = {
  parse: (context) => {
    var _a;
    const { content, url, utils } = context;
    const header = content.query('.post-wrap > .wrap');
    const text = content.query('.post-wrap .text');
    if (!header || !text) return null;
    const profile = author(header, '.info .title', url);
    const date = utils.parseTime(
      (_a = header.query('.info .subtitle')) == null ? void 0 : _a.text()
    );
    const replies =
      content
        .queryAll('.post-page ul > li')
        .map((element) => comment(element, context))
        .filter((post) => !!post) ?? [];
    return {
      discussion: {
        pageUrl: url,
        posts: [
          {
            pageUrl: url,
            ...(profile ? { author: profile } : {}),
            ...(date ? { date } : {}),
            // Images sit next to `.text`, so the whole wrap is the subject body.
            content: { html: text.parent() ?? text },
          },
          ...replies,
        ],
      },
    };
  },
};

export { rule };
