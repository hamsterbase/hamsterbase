import { comments } from './13a81e3197045372.mjs';

const videoPath = /^\/video\/(?:bv[0-9a-z]+|av\d+)/i;
function avatar(element, url) {
  const src = element?.attr('src')?.trim();
  if (src) return src;
  const lazy = element?.attr('data-src')?.trim();
  return lazy ? new URL(lazy, url).href : void 0;
}
function tags(content, url) {
  const result = [];
  for (const link of content.queryAll('.tag-panel .tag-link')) {
    const label = link.text().trim();
    if (!label) continue;
    const href = link.attr('href');
    result.push({ label, ...(href ? { uri: new URL(href, url).href } : {}) });
  }
  return result;
}
const rule = {
  parse: (context) => {
    const { content, url, utils } = context;
    if (!videoPath.test(new URL(url).pathname)) return null;
    const title = content.query('h1.video-title')?.text().trim();
    if (!title) return null;
    const root = content.parent() ?? content;
    const posterUrl = root
      .query('meta[property="og:image"]')
      ?.attr('content')
      ?.trim();
    const embedUrl = root
      .query('meta[property="og:video"]')
      ?.attr('content')
      ?.trim();
    const seconds = Number(
      root.query('meta[property="video:duration"]')?.attr('content')
    );
    const durationSeconds =
      Number.isFinite(seconds) && seconds > 0 ? seconds : void 0;
    const description =
      content.query('#v_desc .basic-desc-info') ?? content.query('#v_desc');
    const profile = content.query('.up-info-container .up-name');
    const name = profile?.text().trim();
    const href = profile?.attr('href');
    const avatarUrl = avatar(
      content.query('.up-info-container .up-avatar img'),
      url
    );
    const videoTags = tags(content, url);
    const posts = comments(content, context);
    return {
      video: {
        title,
        pageUrl: url,
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
                ...(avatarUrl ? { avatarUrl } : {}),
              },
            }
          : {}),
        date: utils.parseTime(content.query('.pubdate-ip-text')?.text().trim()),
        ...(videoTags.length ? { tags: videoTags } : {}),
        ...(posterUrl ? { posterUrl: new URL(posterUrl, url).href } : {}),
        ...(embedUrl ? { embedUrl: new URL(embedUrl, url).href } : {}),
        ...(durationSeconds === void 0 ? {} : { durationSeconds }),
        ...(description?.text().trim()
          ? { description: { html: description } }
          : {}),
      },
      // The video title already heads the page, so the discussion needs no title.
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
