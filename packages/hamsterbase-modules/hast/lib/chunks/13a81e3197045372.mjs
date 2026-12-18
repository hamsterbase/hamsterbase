import { HtmlNodeType } from './8fd3e6c7cc86c9f6.mjs';

const _siteText = String.fromCodePoint(98, 105, 108, 105, 45);
function avatar(element, url) {
  var _a, _b;
  const src =
    (_a = element == null ? void 0 : element.attr('src')) == null
      ? void 0
      : _a.trim();
  if (src) return src;
  const lazy =
    (_b = element == null ? void 0 : element.attr('data-src')) == null
      ? void 0
      : _b.trim();
  return lazy ? new URL(lazy, url).href : void 0;
}
function commentReplies(element) {
  const found = [];
  const walk = (node) => {
    for (const child of node.children()) {
      if (child.nodeType !== HtmlNodeType.Element) continue;
      const next = child;
      if (
        [
          _siteText + 'comment-renderer',
          _siteText + 'comment-reply-renderer',
        ].includes(next.nodeName.toLowerCase())
      )
        found.push(next);
      else walk(next);
    }
  };
  walk(element);
  return found;
}
function parseComment(element, context) {
  var _a;
  const body = element.query('#contents');
  if (!body || (!body.text().trim() && !body.query('img,video,audio,iframe')))
    return null;
  const profile = element.query('#user-name a');
  const name = profile == null ? void 0 : profile.text().trim();
  const href = profile == null ? void 0 : profile.attr('href');
  const avatarUrl = avatar(element.query('#user-avatar img'), context.url);
  const date = context.utils.parseTime(
    (_a = element.query('#pubdate')) == null ? void 0 : _a.text().trim()
  );
  const children = commentReplies(element)
    .map((child) => parseComment(child, context))
    .filter((post) => !!post);
  return {
    ...(name
      ? {
          author: {
            name,
            ...(href
              ? {
                  url: new URL(href, context.url).href,
                }
              : {}),
            ...(avatarUrl
              ? {
                  avatarUrl,
                }
              : {}),
          },
        }
      : {}),
    ...(date
      ? {
          date,
        }
      : {}),
    content: {
      html: body,
    },
    ...(children.length
      ? {
          children,
        }
      : {}),
  };
}
function comments(content, context) {
  const posts = [];
  for (const thread of content.queryAll(
    _siteText + 'comment-thread-renderer'
  )) {
    const root =
      thread.query(':scope > ' + _siteText + 'comment-renderer') ??
      thread.query(_siteText + 'comment-renderer');
    if (!root) continue;
    const post = parseComment(root, context);
    if (post) {
      const replies = thread
        .queryAll(
          _siteText +
            'comment-replies-renderer ' +
            _siteText +
            'comment-reply-renderer'
        )
        .map((reply) => parseComment(reply, context))
        .filter((reply) => !!reply);
      if (replies.length)
        post.children = [...(post.children ?? []), ...replies];
      posts.push(post);
    }
  }
  return posts;
}

export { comments };
