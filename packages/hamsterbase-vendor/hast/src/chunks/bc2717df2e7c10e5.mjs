import { HtmlNodeType } from './8fd3e6c7cc86c9f6.mjs';

function selectBody(source, selector) {
  const body = source.clone();
  function prune(parent) {
    for (const child of parent.queryAll(`:scope > :not(${selector})`)) {
      if (child.query(selector)) prune(child);
      else child.remove();
    }
  }
  prune(body);
  return body;
}
function hasContent(body) {
  return !!body.text().trim() || !!body.query('img[src], video[src]');
}
function author(scope, url) {
  const profile = scope?.query('a.name, .author-username, .comment-title');
  const name = profile?.text().trim();
  if (!name) return void 0;
  const href = profile?.attr('href');
  const avatarUrl = scope
    ?.query('.avatar-item, .author-avatar img, .comment-avatar img')
    ?.attr('src');
  return {
    name,
    ...(href ? { url: new URL(href, url).href } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
function dateLabel(node) {
  const timeString = node
    ?.children()
    .filter((child) => child.nodeType === HtmlNodeType.Text)
    .map((child) => child.text())
    .join('')
    .trim();
  return timeString ? { timeString } : void 0;
}
function comment(item, url) {
  const source = item.query('.right, .comment-body-anchor-host');
  if (!source) return null;
  const body = selectBody(
    source,
    '.content, .comment-picture, .comment-text-box, .picture-item-wrapper'
  );
  if (!hasContent(body)) return null;
  return {
    author: author(item, url),
    date: dateLabel(
      item.query('.info .date > span:first-child, .comment-text-date')
    ),
    content: { html: body },
  };
}
function desktopComments(note, url) {
  const posts = [];
  for (const thread of note.queryAll('.comments-container .parent-comment')) {
    const item = thread.query(':scope > .comment-item');
    const post = item && comment(item, url);
    if (!post) continue;
    const replies = thread
      .queryAll('.reply-container .comment-item')
      .map((reply) => comment(reply, url))
      .filter((reply) => reply !== null);
    if (replies.length) post.children = replies;
    posts.push(post);
  }
  return posts;
}
const rule = {
  parse: ({ content, url }) => {
    const desktop = content.query('#noteContainer');
    const mobile = content.query('.note-view-container');
    const note = desktop ?? mobile?.query('.narmal-note-container');
    if (!note) return null;
    const body = selectBody(
      note,
      desktop
        ? '#detail-desc, .note-slider-img'
        : '.author-desc-content, .note-image-box'
    );
    for (const control of body.queryAll(
      '.swiper-slide-duplicate, .live-tag-wrapper, .author-desc-trigger'
    ))
      control.remove();
    if (!hasContent(body)) return null;
    const title = note
      .query('#detail-title, .content-container .title')
      ?.text()
      .trim();
    const subject = {
      pageUrl: url,
      author: author(note.query('.author-container'), url),
      date: dateLabel(note.query('.note-content .date, .publish-time-text')),
      content: { html: body },
    };
    const posts = desktop
      ? desktopComments(desktop, url)
      : (mobile?.queryAll('.comment-items .comment-item') ?? [])
          .map((item) => comment(item, url))
          .filter((post) => post !== null);
    if (!title)
      return { discussion: { pageUrl: url, posts: [subject, ...posts] } };
    const tags = note
      .queryAll('#detail-desc a.tag, .author-desc-content .topic-item')
      .map((tag) => {
        const href = tag.attr('href');
        return {
          label: tag.text().trim(),
          ...(href ? { uri: new URL(href, url).href } : {}),
        };
      });
    return {
      article: { title, ...subject, ...(tags.length ? { tags } : {}) },
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
