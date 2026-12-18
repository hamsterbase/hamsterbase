function comments({ content, url, utils }) {
  var _a, _b;
  const posts = /* @__PURE__ */ new Map();
  const parents = /* @__PURE__ */ new Map();
  const items = content.queryAll('#comment .comment_list');
  const read = (element, id, quoted = false) => {
    var _a2, _b2;
    const body = element.query(`.p_content_${id}`);
    if (!body) return null;
    const profile = element.query(
      quoted
        ? '.user_name'
        : ':scope > .comment_conBox > .comment_avatar_time .user_name'
    );
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    const avatarUrl =
      (_a2 = element.query(':scope > .comment_avatar .avatar-img')) == null
        ? void 0
        : _a2.attr('src');
    return {
      pageUrl: `${url}#li_comment_${id}`,
      ...(name
        ? {
            author: {
              name,
              ...(href ? { url: new URL(href, url).href } : {}),
              ...(avatarUrl ? { avatarUrl } : {}),
            },
          }
        : {}),
      date: utils.parseTime(
        ((_b2 = element.query(
          ':scope > .comment_conBox > .comment_avatar_time meta[itemprop="datePublished"]'
        )) == null
          ? void 0
          : _b2.attr('content')) ?? void 0
      ),
      content: { html: body },
    };
  };
  for (const item of items) {
    const id =
      (_a = item.attr('id')) == null ? void 0 : _a.replace(/^li_comment_/, '');
    if (!id || posts.has(id)) continue;
    const post = read(item, id);
    if (post) posts.set(id, post);
  }
  for (const item of items) {
    const id =
      (_b = item.attr('id')) == null ? void 0 : _b.replace(/^li_comment_/, '');
    let previous;
    for (const quote of item.queryAll('.comment_blockquote[blockquote_cid]')) {
      const quotedId = quote.attr('blockquote_cid');
      if (!posts.has(quotedId)) {
        const post = read(quote, quotedId, true);
        if (post) posts.set(quotedId, post);
      }
      if (previous && previous !== quotedId) parents.set(quotedId, previous);
      previous = quotedId;
    }
    if (id && previous && id !== previous) parents.set(id, previous);
  }
  const roots = [];
  for (const [id, post] of posts) {
    const parentId = parents.get(id);
    const seen = /* @__PURE__ */ new Set([id]);
    let ancestor = parentId;
    while (ancestor && !seen.has(ancestor)) {
      seen.add(ancestor);
      ancestor = parents.get(ancestor);
    }
    const parent = !ancestor && parentId ? posts.get(parentId) : void 0;
    if (parent) (parent.children ??= []).push(post);
    else roots.push(post);
  }
  return roots;
}

const rule = {
  parse: (context) => {
    var _a, _b;
    const { content, url, utils } = context;
    const post = content.query('article#articleId');
    const title =
      (_a = post == null ? void 0 : post.query('h1.item-name')) == null
        ? void 0
        : _a.text().trim();
    if (!post || !title || !post.query('p[itemprop="description"]'))
      return null;
    const body = post.clone();
    for (const control of body.queryAll(
      '.item-name, .recommend-tab, .brand-card-box, .the-end'
    ))
      control.remove();
    const profile = content.query('.author-title');
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
    const posts = comments(context);
    return {
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
      article: {
        title,
        pageUrl: url,
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          (_b = post.query('.xilie > span')) == null ? void 0 : _b.text().trim()
        ),
        content: { html: body },
      },
    };
  },
};

export { rule };
