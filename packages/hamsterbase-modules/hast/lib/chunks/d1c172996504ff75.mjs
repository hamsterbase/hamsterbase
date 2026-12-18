const floorId = /^td_(tpc|\d+)$/;
function hasContent(element) {
  return (
    !!element &&
    (!!element.text().trim() || !!element.query('img,video,audio,iframe'))
  );
}
function publishTime(cell) {
  var _a;
  return (
    ((_a = cell.query('div.tiptop span.fl.gray')) == null
      ? void 0
      : _a.text().trim()) || void 0
  );
}
function author(cell, url) {
  var _a, _b, _c, _d;
  const column = (_a = cell.parent()) == null ? void 0 : _a.query('th.r_two');
  const name =
    (_b =
      column == null
        ? void 0
        : column.query('a[href*="action-show-uid-"] strong')) == null
      ? void 0
      : _b.text().trim();
  if (!column || !name) return void 0;
  const profile = column.query('a[href*="action-show-uid-"]');
  const href = profile == null ? void 0 : profile.attr('href');
  const avatarUrl =
    (_d =
      (_c = column.query('.user-pic img')) == null ? void 0 : _c.attr('src')) ==
    null
      ? void 0
      : _d.trim();
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
function parseFloor(cell, { url, utils }) {
  var _a;
  const id =
    (_a = floorId.exec(cell.attr('id') ?? '')) == null ? void 0 : _a[1];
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
    var _a;
    const { content, url, utils } = context;
    const title =
      (_a = content.query('#subject_tpc')) == null ? void 0 : _a.text().trim();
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
