function author(element, url) {
  const name = element == null ? void 0 : element.text().trim();
  const href = element == null ? void 0 : element.attr('href');
  return name
    ? { name, ...(href ? { url: new URL(href, url).href } : {}) }
    : void 0;
}
function parsePost(element, pageUrl, context) {
  var _a, _b, _c, _d;
  const { url, utils } = context;
  const body = element.query('.js-post-body, .post-text');
  if (!body) return null;
  const signature = element.queryAll('.post-signature').find((item) => {
    var _a2;
    return /^(asked|answered)\b/.test(
      ((_a2 = item.query('.user-action-time')) == null
        ? void 0
        : _a2.text().trim()) ?? ''
    );
  });
  const profile =
    (signature == null ? void 0 : signature.query('.user-details > a')) ??
    (signature == null
      ? void 0
      : signature.query('.user-details [itemprop="name"]')) ??
    null;
  const timeString =
    (_a =
      signature == null
        ? void 0
        : signature.query('.user-action-time .relativetime')) == null
      ? void 0
      : _a.attr('title');
  const children = [];
  for (const comment of element.queryAll('.comments-list .comment')) {
    const content = comment.query('.comment-copy');
    if (!content) continue;
    const href =
      (_b = comment.query('.comment-link')) == null ? void 0 : _b.attr('href');
    const date =
      (_d =
        (_c = comment.query('.comment-date [title]')) == null
          ? void 0
          : _c.attr('title')) == null
        ? void 0
        : _d.split(',')[0].trim();
    children.push({
      ...(href ? { pageUrl: new URL(href, url).href } : {}),
      author: author(comment.query('.comment-user'), url),
      date: utils.parseTime(date),
      content: { html: content },
    });
  }
  return {
    pageUrl,
    author: author(profile, url),
    date: utils.parseTime(timeString ?? void 0),
    content: { html: body },
    ...(children.length ? { children } : {}),
  };
}
const rule = {
  parse: (context) => {
    var _a;
    const { content, url } = context;
    const question = content.query('#question[data-questionid]');
    const id = question == null ? void 0 : question.attr('data-questionid');
    const title =
      (_a = content.query('#question-header h1')) == null
        ? void 0
        : _a.text().trim();
    if (!question || !id || !/^\d+$/.test(id) || !title) return null;
    const pageUrl = new URL(`/questions/${id}`, url).href;
    const primary = parsePost(question, pageUrl, context);
    if (!primary) return null;
    const posts = [primary];
    for (const answer of content.queryAll('#answers .answer[data-answerid]')) {
      const answerId = answer.attr('data-answerid');
      if (
        !answerId ||
        !/^\d+$/.test(answerId) ||
        answer.attr('data-parentid') !== id
      )
        continue;
      const post = parsePost(
        answer,
        new URL(`/a/${answerId}`, url).href,
        context
      );
      if (post) posts.push(post);
    }
    return { discussion: { pageUrl: url, title, posts } };
  },
};

export { rule };
