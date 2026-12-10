function topicAuthor(element, url) {
  const profile = element.query('small.gray a');
  const name = profile?.text().trim();
  if (!profile || !name) return void 0;
  const href = profile.attr('href');
  const avatarUrl = element.query('.fr img.avatar')?.attr('src');
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
function replyAuthor(element, url) {
  const profile = element.query('strong a.dark');
  const name = profile?.text().trim();
  if (!profile || !name) return void 0;
  const href = profile.attr('href');
  const avatarUrl = element.query('img.avatar')?.attr('src');
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
function replies(content, { url, utils }) {
  const topic = new URL(url);
  topic.hash = '';
  const posts = [];
  for (const cell of content.queryAll('#Main .box .cell[id^="r_"]')) {
    const body = cell.query('.reply_content');
    if (!body || (!body.text().trim() && !body.query('img,video,audio,iframe')))
      continue;
    const author = replyAuthor(cell, url);
    const floor = cell.query('.fr .no')?.text().trim();
    const date = utils.parseTime(
      cell.query('span.ago[title]')?.attr('title') ?? void 0
    );
    posts.push({
      ...(floor && /^\d+$/.test(floor)
        ? { pageUrl: `${topic.href}#reply${floor}` }
        : {}),
      ...(author ? { author } : {}),
      ...(date ? { date } : {}),
      content: { html: body },
    });
  }
  return posts;
}
const rule = {
  parse: (context) => {
    const { content, url, utils } = context;
    if (!content.query('.header h1') || !content.query('.topic_content'))
      return null;
    const authorBox = content.query('.header');
    const title = authorBox.query('h1').text().trim();
    const dateElement = authorBox.query('span[title]');
    const dateStr = dateElement.attr('title');
    const articleContent = content.query('.topic_content');
    const supplements = [];
    const topicBox = authorBox.parent();
    for (const item of topicBox?.queryAll(':scope > .subtle') ?? []) {
      const body = item.query('.topic_content');
      if (!body) continue;
      const label = item.query('.fade')?.text().split('\xB7')[0].trim();
      const time = item.query('.fade span[title]');
      supplements.push({
        ...(label ? { title: label } : {}),
        date: utils.parseTime(time?.attr('title') ?? time?.text().trim()),
        content: { html: body },
      });
    }
    const author = topicAuthor(authorBox, url);
    const posts = replies(content, context);
    return {
      article: {
        title,
        content: {
          html: articleContent,
        },
        ...(author ? { author } : {}),
        date: utils.parseTime(dateStr),
        ...(supplements.length ? { supplements } : {}),
      },
      ...(posts.length ? { discussion: { pageUrl: url, title, posts } } : {}),
    };
  },
};

export { rule };
