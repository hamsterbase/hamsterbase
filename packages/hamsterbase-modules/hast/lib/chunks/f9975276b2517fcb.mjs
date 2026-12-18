function metadata(element, { url, utils }) {
  var _a;
  const profile = element.query('.hnuser');
  const name = profile == null ? void 0 : profile.text().trim();
  const href = profile == null ? void 0 : profile.attr('href');
  const timeString =
    (_a = element.query('.age')) == null ? void 0 : _a.attr('title');
  const date = timeString
    ? utils.parseTime(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(timeString)
          ? `${timeString}Z`
          : timeString
      )
    : void 0;
  return {
    ...(name
      ? { author: { name, ...(href ? { url: new URL(href, url).href } : {}) } }
      : {}),
    ...(date ? { date: { ...date, timeString } } : {}),
  };
}
const rule = {
  parse: (context) => {
    var _a, _b, _c;
    const { content, url } = context;
    const page = new URL(url);
    const id = page.searchParams.get('id');
    if (page.pathname !== '/item' || !id || !/^\d+$/.test(id)) return null;
    const main = content.query('.fatitem');
    const story = main == null ? void 0 : main.query('.athing');
    const title =
      (_a =
        story == null ? void 0 : story.query('.titleline > a, a.titlelink')) ==
      null
        ? void 0
        : _a.text().trim();
    if (!main || (story == null ? void 0 : story.attr('id')) !== id || !title)
      return null;
    const primary = {
      pageUrl: new URL(`item?id=${id}`, url).href,
      ...metadata(main, context),
      content: { html: main },
    };
    const stack = [];
    for (const row of content.queryAll('.comment-tree .comtr')) {
      const depth = Number(
        ((_b = row.query('.ind')) == null ? void 0 : _b.attr('indent')) ?? 0
      );
      if (!Number.isSafeInteger(depth) || depth < 0) continue;
      while (stack.length && stack[stack.length - 1].depth >= depth)
        stack.pop();
      const body = row.query('.commtext');
      const commentId = row.attr('id');
      if (
        !(body == null ? void 0 : body.text().trim()) ||
        !commentId ||
        !/^\d+$/.test(commentId)
      )
        continue;
      const post = {
        pageUrl: new URL(`item?id=${commentId}`, url).href,
        ...metadata(row, context),
        content: { html: body },
      };
      const parent =
        ((_c = stack[stack.length - 1]) == null ? void 0 : _c.post) ?? primary;
      (parent.children ??= []).push(post);
      stack.push({ depth, post });
    }
    return { discussion: { pageUrl: url, title, posts: [primary] } };
  },
};

export { rule };
