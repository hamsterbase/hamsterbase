function metadata(element, { url, utils }) {
  const profile = element.query('.hnuser');
  const name = profile?.text().trim();
  const href = profile?.attr('href');
  const timeString = element.query('.age')?.attr('title');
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
    const { content, url } = context;
    const page = new URL(url);
    const id = page.searchParams.get('id');
    if (page.pathname !== '/item' || !id || !/^\d+$/.test(id)) return null;
    const main = content.query('.fatitem');
    const story = main?.query('.athing');
    const title = story?.query('.titleline > a, a.titlelink')?.text().trim();
    if (!main || story?.attr('id') !== id || !title) return null;
    const primary = {
      pageUrl: new URL(`item?id=${id}`, url).href,
      ...metadata(main, context),
      content: { html: main },
    };
    const stack = [];
    for (const row of content.queryAll('.comment-tree .comtr')) {
      const depth = Number(row.query('.ind')?.attr('indent') ?? 0);
      if (!Number.isSafeInteger(depth) || depth < 0) continue;
      while (stack.length && stack.at(-1).depth >= depth) stack.pop();
      const body = row.query('.commtext');
      const commentId = row.attr('id');
      if (!body?.text().trim() || !commentId || !/^\d+$/.test(commentId))
        continue;
      const post = {
        pageUrl: new URL(`item?id=${commentId}`, url).href,
        ...metadata(row, context),
        content: { html: body },
      };
      const parent = stack.at(-1)?.post ?? primary;
      (parent.children ??= []).push(post);
      stack.push({ depth, post });
    }
    return { discussion: { pageUrl: url, title, posts: [primary] } };
  },
};

export { rule };
