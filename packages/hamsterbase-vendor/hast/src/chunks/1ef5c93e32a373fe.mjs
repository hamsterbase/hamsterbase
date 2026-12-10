function backgroundAvatar(element) {
  const style = element?.attr('style') ?? '';
  const match = /background-image\s*:\s*url\(\s*(['"]?)(.*?)\1\s*\)/i.exec(
    style
  );
  return match?.[2]?.trim() || void 0;
}
function avatarUrl(element) {
  if (!element) return void 0;
  return (
    element.query('img')?.attr('src')?.trim() ||
    backgroundAvatar(element) ||
    backgroundAvatar(element.parent())
  );
}
function author(element, nameSelector, url) {
  const name = element.query(nameSelector)?.text().trim();
  if (!name) return void 0;
  const profile =
    element.query('a.avatar[href]') ?? element.query('a[href*="/users/"]');
  const href = profile?.attr('href');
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
  const body = element.query('.body');
  const profile = author(element, '.info .username', url);
  if (!body) return null;
  const content = body.clone();
  content.query('.hot-replies')?.remove();
  if (!content.text().trim() && !content.query('img,video,audio,iframe'))
    return null;
  const children = hotReplies(body);
  return {
    ...(profile ? { author: profile } : {}),
    date: utils.parseTime(element.query('.info .time')?.text()),
    content: { html: content },
    ...(children.length ? { children } : {}),
  };
}
const rule = {
  parse: (context) => {
    const { content, url, utils } = context;
    const header = content.query('.post-wrap > .wrap');
    const text = content.query('.post-wrap .text');
    if (!header || !text) return null;
    const profile = author(header, '.info .title', url);
    const date = utils.parseTime(header.query('.info .subtitle')?.text());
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
