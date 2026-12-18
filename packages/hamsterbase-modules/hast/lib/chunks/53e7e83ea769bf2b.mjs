const _siteText5 = String.fromCodePoint(116, 119, 105, 116, 116, 101, 114);
const _siteText4 = String.fromCodePoint(120, 46, 99, 111, 109);
const _siteText3 = String.fromCodePoint(
  109,
  111,
  98,
  105,
  108,
  101,
  46,
  116,
  119,
  105,
  116,
  116,
  101,
  114,
  46,
  99,
  111,
  109
);
const _siteText2 = String.fromCodePoint(
  116,
  119,
  105,
  116,
  116,
  101,
  114,
  46,
  99,
  111,
  109
);
const _siteText = String.fromCodePoint(84, 119, 101, 101, 116);
function isQuotedPost(element) {
  return (
    element.attr('data-testid') === 'quote' + _siteText ||
    (element.nodeName.toLowerCase() === 'div' &&
      element.attr('role') === 'link' &&
      !!element.query('[data-testid="User-Name"]'))
  );
}
function postId(href, base) {
  var _a;
  try {
    const url = new URL(href, base);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      ![
        _siteText2,
        'www.' + _siteText2,
        _siteText3,
        _siteText4,
        'www.' + _siteText4,
      ].includes(url.hostname)
    )
      return;
    return (_a =
      /^\/(?:[^/]+\/(?:status|article)|i\/web\/status)\/(\d+)\/?$/.exec(
        url.pathname
      )) == null
      ? void 0
      : _a[1];
  } catch {
    return;
  }
}
function ancestorCount(element) {
  let count = 0;
  for (let parent = element.parent(); parent; parent = parent.parent()) {
    count++;
  }
  return count;
}
function ancestorsWithin(element, scopeDepth) {
  const chain = [];
  for (let parent = element.parent(); parent; parent = parent.parent()) {
    chain.push(parent);
  }
  return chain.slice(0, Math.max(0, chain.length - 1 - scopeDepth));
}
function ownPostElements(post, selector) {
  if (post.nodeName.toLowerCase() !== 'article') return [];
  const postDepth = ancestorCount(post);
  return post.queryAll(`:scope ${selector}`).filter((element) => {
    for (const ancestor of ancestorsWithin(element, postDepth)) {
      if (ancestor.nodeName.toLowerCase() === 'article') return false;
      const testId = ancestor.attr('data-testid');
      if (
        testId === _siteText5 + 'ArticleRichTextView' ||
        testId === 'simple' + _siteText ||
        isQuotedPost(ancestor)
      )
        return false;
    }
    return true;
  });
}
function permalink(post, base) {
  for (const link of ownPostElements(post, 'a[href]')) {
    const time = link.query('time[datetime]');
    if (!time) continue;
    const href = link
      .attr('href')
      .replace(/^([^?#]*\/status\/\d+)\/history\/?(?=[?#]|$)/, '$1');
    const id = postId(href, base);
    if (id)
      return {
        id,
        href: new URL(href, base).href,
        time,
      };
  }
}

export {
  ancestorCount,
  ancestorsWithin,
  isQuotedPost,
  ownPostElements,
  permalink,
  postId,
};
