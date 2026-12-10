const _siteText = String.fromCodePoint(114, 101, 100, 100, 105, 116);
const postPath = /^\/r\/[^/]+\/comments\/([a-z0-9]+)(?:\/|$)/i;
function hasContent(element) {
  return !!element.text().trim() || !!element.query('img,video,audio,iframe');
}
function richText(element, thingId) {
  return element.query(`[id="${thingId}-post-rtjson-content"]`);
}
function author(element, linkSelector, url) {
  const link = element.query(linkSelector);
  const name = link?.text().trim() || element.attr('author')?.trim();
  if (!name) return void 0;
  const href = link?.attr('href');
  return {
    name,
    ...(href
      ? {
          url: new URL(href, url).href,
        }
      : {}),
  };
}
function parseComment(element, context) {
  const thingId = element.attr('thingid')?.trim();
  const body = thingId ? richText(element, thingId) : null;
  if (!thingId || !body || !hasContent(body)) return null;
  const profile = author(element, '.author-name-meta a', context.url);
  const avatarUrl = element.attr('avatar')?.trim();
  const permalink = element.attr('permalink')?.trim();
  const date = context.utils.parseTime(
    element.attr('created')?.trim() || void 0
  );
  return {
    ...(permalink
      ? {
          pageUrl: new URL(permalink, context.url).href,
        }
      : {}),
    ...(profile
      ? {
          author: {
            ...profile,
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
  };
}
function comments(element, context) {
  const parsed = new Map();
  const links = [];
  for (const node of element.queryAll('sh' + _siteText + '-comment')) {
    const thingId = node.attr('thingid')?.trim();
    if (!thingId || parsed.has(thingId)) continue;
    const post = parseComment(node, context);
    if (!post) continue;
    parsed.set(thingId, post);
    links.push({
      post,
      parentId: node.attr('parentid')?.trim() || void 0,
    });
  }
  const posts = [];
  for (const { post, parentId } of links) {
    const parent = parentId ? parsed.get(parentId) : void 0;
    if (parent) (parent.children ??= []).push(post);
    else posts.push(post);
  }
  return posts;
}
const rule = {
  parse: (context) => {
    const { content, url, utils } = context;
    const match = postPath.exec(new URL(url).pathname);
    if (!match) return null;
    const postId = `t3_${match[1].toLowerCase()}`;
    const element = content.query(
      `${'sh' + _siteText + '-post[id="'}${postId}"]`
    );
    const title = element?.query('h1[slot="title"]')?.text().trim();
    if (!element || !title) return null;
    const body = richText(element, postId);
    if (!body || !hasContent(body)) return null;
    const profile = author(element, 'a.author-name', url);
    const permalink = element.attr('permalink')?.trim();
    const date = utils.parseTime(
      element.attr('created-timestamp')?.trim() || void 0
    );
    const posts = comments(content, context);
    return {
      article: {
        ...(permalink
          ? {
              pageUrl: new URL(permalink, url).href,
            }
          : {}),
        title,
        ...(profile
          ? {
              author: profile,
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
      },
      ...(posts.length
        ? {
            discussion: {
              pageUrl: url,
              title,
              posts,
            },
          }
        : {}),
    };
  },
};

export { rule };
