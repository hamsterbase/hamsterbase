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
function statusId(href, base) {
  try {
    const url = new URL(href, base);
    if (
      ![
        _siteText2,
        'www.' + _siteText2,
        _siteText3,
        _siteText4,
        'www.' + _siteText4,
      ].includes(url.hostname)
    )
      return;
    return /^\/(?:[^/]+|i\/web)\/status\/(\d+)\/?$/.exec(url.pathname)?.[1];
  } catch {
    return;
  }
}
function permalink(post, base) {
  for (const link of post.queryAll('a[href]')) {
    const href = link.attr('href');
    const time = link.query('time[datetime]');
    const id = statusId(href, base);
    if (!time || !id) continue;
    let parent = link.parent();
    while (parent && parent.nodeName.toLowerCase() !== 'article') {
      if (isQuotedPost(parent)) break;
      parent = parent.parent();
    }
    if (parent?.nodeName.toLowerCase() === 'article')
      return {
        id,
        href: new URL(href, base).href,
        time,
      };
  }
}

export { isQuotedPost, permalink, statusId };
