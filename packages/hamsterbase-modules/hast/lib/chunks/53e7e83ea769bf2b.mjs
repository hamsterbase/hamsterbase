const _siteText6 = String.fromCodePoint(116, 119, 101, 101, 116);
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
function hasClass(element, name) {
  return (element.attr('class') ?? '').split(/\s+/).includes(name);
}
function isModernPost(element) {
  return (
    element.nodeName.toLowerCase() === 'article' &&
    element.attr('data-testid') !== _siteText6 &&
    !!element.query('[data-post-avatar="true"]')
  );
}
function isModernNestedBoundary(ancestor) {
  const tag = ancestor.nodeName.toLowerCase();
  if (tag === 'article' || tag === 'section') return true;
  if (
    ancestor.attr('data-article-part') === 'body' ||
    ancestor.attr('data-composer') !== null
  )
    return true;
  const id = ancestor.attr('id') ?? '';
  if (id.endsWith('-attachments') || id.endsWith('-text')) return true;
  if (
    tag === 'div' &&
    ancestor.attr('dir') === 'auto' &&
    hasClass(ancestor, 'whitespace-pre-wrap')
  )
    return true;
  return false;
}
function ownModernPostElements(post, selector) {
  if (post.nodeName.toLowerCase() !== 'article') return [];
  const postDepth = ancestorCount(post);
  return post.queryAll(`:scope ${selector}`).filter((element) => {
    for (const ancestor of ancestorsWithin(element, postDepth)) {
      if (isModernNestedBoundary(ancestor)) return false;
    }
    return true;
  });
}
function modernPermalink(post, base) {
  const links = ownModernPostElements(post, 'a[href]');
  const parseLink = (link) => {
    const href = link
      .attr('href')
      .replace(/^([^?#]*\/status\/\d+)\/history\/?(?=[?#]|$)/, '$1');
    const id = postId(href, base);
    if (!id) return void 0;
    const time = link.query('time[datetime]');
    const timeString =
      (time == null ? void 0 : time.attr('datetime')) ??
      (link.text().trim() || void 0);
    return {
      id,
      href: new URL(href, base).href,
      timeString,
    };
  };
  for (const link of links) {
    if (!link.query('time[datetime]')) continue;
    const parsed = parseLink(link);
    if (parsed) return parsed;
  }
  for (const link of links) {
    if (link.attr('data-base-ui-tooltip-trigger') === null) continue;
    const parsed = parseLink(link);
    if (parsed) return parsed;
  }
  for (const link of links) {
    const parsed = parseLink(link);
    if (parsed) return parsed;
  }
}
function modernTextElement(post) {
  if (post.nodeName.toLowerCase() !== 'article') return void 0;
  const postDepth = ancestorCount(post);
  const insideBodyOrSubpost = (element) =>
    ancestorsWithin(element, postDepth).some((ancestor) => {
      const tag = ancestor.nodeName.toLowerCase();
      const id = ancestor.attr('id') ?? '';
      return (
        tag === 'article' ||
        tag === 'section' ||
        ancestor.attr('data-article-part') !== null ||
        ancestor.attr('data-composer') !== null ||
        id.endsWith('-attachments')
      );
    });
  const textSpan = post
    .queryAll(':scope [id$="-text"]')
    .find((element) => !insideBodyOrSubpost(element));
  if (textSpan) return textSpan;
  return post
    .queryAll(':scope div[dir="auto"]')
    .find(
      (element) =>
        hasClass(element, 'whitespace-pre-wrap') &&
        hasClass(element, 'letterforms-chirp') &&
        !insideBodyOrSubpost(element) &&
        (!!element.text().trim() || !!element.query('img'))
    );
}
function modernAttachments(post) {
  if (post.nodeName.toLowerCase() !== 'article') return void 0;
  const postDepth = ancestorCount(post);
  return post.queryAll(':scope [id$="-attachments"]').find(
    (element) =>
      !ancestorsWithin(element, postDepth).some((ancestor) => {
        const tag = ancestor.nodeName.toLowerCase();
        return (
          tag === 'article' ||
          tag === 'section' ||
          ancestor.attr('data-article-part') !== null ||
          ancestor.attr('data-composer') !== null
        );
      }) && !!element.query('a[href], img, video')
  );
}

export {
  ancestorCount,
  ancestorsWithin,
  isModernPost,
  isQuotedPost,
  modernAttachments,
  modernPermalink,
  modernTextElement,
  ownModernPostElements,
  ownPostElements,
  permalink,
  postId,
};
