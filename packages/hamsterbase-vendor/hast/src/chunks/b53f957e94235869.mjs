function author(element, url) {
  const name = element?.text().trim();
  const href = element?.attr('href');
  return name
    ? { name, ...(href ? { url: new URL(href, url).href } : {}) }
    : void 0;
}
function parsePost(element, pageUrl, context) {
  const { url, utils } = context;
  const body = element.query('.js-post-body, .post-text');
  if (!body) return null;
  const signature = element
    .queryAll('.post-signature')
    .find((item) =>
      /^(asked|answered)\b/.test(
        item.query('.user-action-time')?.text().trim() ?? ''
      )
    );
  const profile =
    signature?.query('.user-details > a') ??
    signature?.query('.user-details [itemprop="name"]') ??
    null;
  const timeString = signature
    ?.query('.user-action-time .relativetime')
    ?.attr('title');
  const children = [];
  for (const comment of element.queryAll('.comments-list .comment')) {
    const content = comment.query('.comment-copy');
    if (!content) continue;
    const href = comment.query('.comment-link')?.attr('href');
    const date = comment
      .query('.comment-date [title]')
      ?.attr('title')
      ?.split(',')[0]
      .trim();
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
    const { content, url } = context;
    const question = content.query('#question[data-questionid]');
    const id = question?.attr('data-questionid');
    const title = content.query('#question-header h1')?.text().trim();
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
