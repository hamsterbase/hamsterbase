const datePattern = /^(\d{4}-\d{2}-\d{2}|\d{2}-\d{2})$/;
function nesting(element) {
  let depth = 0;
  let parent = element.parent();
  while (parent) {
    depth += 1;
    parent = parent.parent();
  }
  return depth;
}
function hasAncestorClass(element, name) {
  let parent = element.parent();
  while (parent) {
    if ((parent.attr('class') ?? '').split(/\s+/).includes(name)) return true;
    parent = parent.parent();
  }
  return false;
}
function commentAuthor(element, url) {
  var _a;
  const profile = element
    .queryAll('a[href*="/people/"]')
    .find((link) => link.text().trim());
  if (!profile) return void 0;
  const name = profile.text().trim();
  if (!name) return void 0;
  const href = profile.attr('href');
  const avatarUrl =
    (_a = element.query('img.Avatar')) == null ? void 0 : _a.attr('src');
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
function commentDate(element) {
  for (const span of element.queryAll('span')) {
    const text = span.text().trim();
    if (datePattern.test(text) && !hasAncestorClass(span, 'CommentContent'))
      return text;
  }
  return void 0;
}
function parseComments(container, context) {
  var _a;
  const { url, utils } = context;
  const entries = container
    .queryAll('.CommentContent')
    .map((element) => {
      var _a2;
      return {
        element,
        item: (_a2 = element.parent()) == null ? void 0 : _a2.parent(),
      };
    })
    .filter((entry) => !!entry.item);
  if (!entries.length) return [];
  const base = Math.min(...entries.map(({ item }) => nesting(item)));
  const posts = [];
  const stack = [];
  for (const { element, item } of entries) {
    if (!element.text().trim() && !element.query('img,video,audio,iframe'))
      continue;
    const author = commentAuthor(item, url);
    const date = commentDate(item);
    const post = {
      ...(author ? { author } : {}),
      ...(date
        ? {
            date: /^\d{4}-\d{2}-\d{2}$/.test(date)
              ? { ...utils.parseTime(date), timeString: date }
              : { timeString: date },
          }
        : {}),
      content: { html: element },
    };
    const depth = nesting(item) - base;
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    const parent = (_a = stack[stack.length - 1]) == null ? void 0 : _a.post;
    if (parent) (parent.children ??= []).push(post);
    else posts.push(post);
    stack.push({ depth, post });
  }
  return posts;
}
const rule = {
  parse: (context) => {
    const { content, url, utils } = context;
    if (
      !content.query('.Post-content .Post-Header .Post-Title') ||
      !content.query('.Post-content .Post-RichTextContainer')
    )
      return null;
    const article = content.query('.Post-content');
    const header = article.query('.Post-Header');
    const title = header.query('.Post-Title').text().trim();
    const authorInfo = header.query('.AuthorInfo');
    const authorName = authorInfo.query('.AuthorInfo-name').text().trim();
    const publishTime = utils.parseTime(
      article.query('.ContentItem-time').text().trim(),
      'YYYY-MM-DD HH:mm'
    );
    const contentBody = article.query('.Post-RichTextContainer');
    const container = content.query('.Comments-container');
    const posts = container ? parseComments(container, context) : [];
    return {
      article: {
        title,
        date: publishTime,
        author: {
          name: authorName,
        },
        content: {
          html: contentBody,
        },
      },
      ...(posts.length ? { discussion: { pageUrl: url, title, posts } } : {}),
    };
  },
};

export { rule };
