const floorId = /^td_(tpc|\d+)$/;
function hasContent(element) {
  return (
    !!element &&
    (!!element.text().trim() || !!element.query('img,video,audio,iframe'))
  );
}
function publishTime(cell) {
  return cell.query('div.tiptop span.fl.gray')?.text().trim() || void 0;
}
function author(cell, url) {
  const column = cell.parent()?.query('th.r_two');
  const name = column
    ?.query('a[href*="action-show-uid-"] strong')
    ?.text()
    .trim();
  if (!column || !name) return void 0;
  const profile = column.query('a[href*="action-show-uid-"]');
  const href = profile?.attr('href');
  const avatarUrl = column.query('.user-pic img')?.attr('src')?.trim();
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
function parseFloor(cell, { url, utils }) {
  const id = floorId.exec(cell.attr('id') ?? '')?.[1];
  if (!id) return null;
  const body = cell.query('div.tpc_content');
  if (!hasContent(body)) return null;
  const profile = author(cell, url);
  const date = utils.parseTime(publishTime(cell));
  return {
    pageUrl: `${url}#p_${id}`,
    ...(profile ? { author: profile } : {}),
    ...(date ? { date } : {}),
    content: { html: body },
  };
}
const rule = {
  parse: (context) => {
    const { content, url, utils } = context;
    const title = content.query('#subject_tpc')?.text().trim();
    if (!title) return null;
    const page = new URL(url);
    page.hash = '';
    const posts = [];
    for (const cell of content.queryAll('[id^="td_"]')) {
      const post = parseFloor(cell, { url: page.href, utils });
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
