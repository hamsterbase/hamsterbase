import { comments } from './13a81e3197045372.mjs';

const videoPath = /^\/video\/(?:bv[0-9a-z]+|av\d+)/i;
function avatar(element, url) {
  var _a, _b;
  const src =
    (_a = element == null ? void 0 : element.attr('src')) == null
      ? void 0
      : _a.trim();
  if (src) return src;
  const lazy =
    (_b = element == null ? void 0 : element.attr('data-src')) == null
      ? void 0
      : _b.trim();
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
    var _a, _b, _c, _d, _e, _f, _g;
    const { content, url, utils } = context;
    if (!videoPath.test(new URL(url).pathname)) return null;
    const title =
      (_a = content.query('h1.video-title')) == null
        ? void 0
        : _a.text().trim();
    if (!title) return null;
    const root = content.parent() ?? content;
    const posterUrl =
      (_c =
        (_b = root.query('meta[property="og:image"]')) == null
          ? void 0
          : _b.attr('content')) == null
        ? void 0
        : _c.trim();
    const embedUrl =
      (_e =
        (_d = root.query('meta[property="og:video"]')) == null
          ? void 0
          : _d.attr('content')) == null
        ? void 0
        : _e.trim();
    const seconds = Number(
      (_f = root.query('meta[property="video:duration"]')) == null
        ? void 0
        : _f.attr('content')
    );
    const durationSeconds =
      Number.isFinite(seconds) && seconds > 0 ? seconds : void 0;
    const description =
      content.query('#v_desc .basic-desc-info') ?? content.query('#v_desc');
    const profile = content.query('.up-info-container .up-name');
    const name = profile == null ? void 0 : profile.text().trim();
    const href = profile == null ? void 0 : profile.attr('href');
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
        date: utils.parseTime(
          (_g = content.query('.pubdate-ip-text')) == null
            ? void 0
            : _g.text().trim()
        ),
        ...(videoTags.length ? { tags: videoTags } : {}),
        ...(posterUrl ? { posterUrl: new URL(posterUrl, url).href } : {}),
        ...(embedUrl ? { embedUrl: new URL(embedUrl, url).href } : {}),
        ...(durationSeconds === void 0 ? {} : { durationSeconds }),
        ...((description == null ? void 0 : description.text().trim())
          ? { description: { html: description } }
          : {}),
      },
      // The video title already heads the page, so the discussion needs no title.
      ...(posts.length ? { discussion: { pageUrl: url, posts } } : {}),
    };
  },
};

export { rule };
