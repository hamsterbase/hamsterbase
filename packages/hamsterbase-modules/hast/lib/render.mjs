import { h } from 'preact';
import renderToString from 'preact-render-to-string';
import { enableLivePhotos } from './chunks/9b3afe33d4bff19b.mjs';

var deDE = {
  admonition: {
    info: 'Hinweis',
    tip: 'Tipp',
    warning: 'Warnung',
    danger: 'Achtung',
  },
  galleryStackToggle: 'Alle anzeigen',
  galleryLabel: 'Bildergalerie',
  galleryPrev: 'Vorheriges Bild',
  galleryNext: 'Nächstes Bild',
  playLivePhoto: 'Live-Foto abspielen',
  watchVideo: 'Video ansehen',
  mathFallbackTitle:
    'Formel konnte nicht gerendert werden; rohes LaTeX wird angezeigt',
  primaryPost: 'Originalbeitrag',
  viewOriginal: 'Original ansehen',
  viewOriginalVideo: 'Originalvideo ansehen',
  replies: 'Antworten',
};

var enUS = {
  admonition: {
    info: 'Note',
    tip: 'Tip',
    warning: 'Warning',
    danger: 'Danger',
  },
  galleryStackToggle: 'Show all',
  galleryLabel: 'Image gallery',
  galleryPrev: 'Previous image',
  galleryNext: 'Next image',
  playLivePhoto: 'Play live photo',
  watchVideo: 'Watch video',
  mathFallbackTitle: 'Could not render formula; showing raw LaTeX',
  primaryPost: 'Original post',
  viewOriginal: 'View original',
  viewOriginalVideo: 'View original video',
  replies: 'Replies',
};

var jaJP = {
  admonition: { info: '補足', tip: 'ヒント', warning: '警告', danger: '注意' },
  galleryStackToggle: 'すべて表示',
  galleryLabel: '画像ギャラリー',
  galleryPrev: '前の画像',
  galleryNext: '次の画像',
  playLivePhoto: 'ライブフォトを再生',
  watchVideo: '動画を見る',
  mathFallbackTitle: '数式を描画できないため、元の LaTeX を表示しています',
  primaryPost: '元の投稿',
  viewOriginal: '元の記事を見る',
  viewOriginalVideo: '元の動画を見る',
  replies: '返信',
};

var zhCN = {
  admonition: { info: '说明', tip: '提示', warning: '警告', danger: '危险' },
  galleryStackToggle: '逐张查看',
  galleryLabel: '图片集',
  galleryPrev: '上一张',
  galleryNext: '下一张',
  playLivePhoto: '播放实况照片',
  watchVideo: '查看视频',
  mathFallbackTitle: '公式无法渲染，显示原始 LaTeX',
  primaryPost: '主帖',
  viewOriginal: '查看原文',
  viewOriginalVideo: '查看原视频',
  replies: '回复',
};

const DEFAULT_LOCALE = 'zh-CN';
const FALLBACK_LOCALE = 'en-US';
const messagesByLocale = {
  'zh-CN': zhCN,
  'en-US': enUS,
  'de-DE': deDE,
  'ja-JP': jaJP,
};
function findMessages(canonical) {
  const lower = canonical.toLowerCase();
  for (const [key, messages] of Object.entries(messagesByLocale)) {
    if (key.toLowerCase() === lower) return messages;
  }
  const primary = lower.split('-')[0];
  for (const [key, messages] of Object.entries(messagesByLocale)) {
    if (key.toLowerCase().split('-')[0] === primary) return messages;
  }
  return messagesByLocale[FALLBACK_LOCALE];
}
function resolveRenderLocale(locale) {
  const normalized = locale == null ? void 0 : locale.trim().replace(/_/g, '-');
  let canonical = DEFAULT_LOCALE;
  if (normalized) {
    try {
      canonical = Intl.getCanonicalLocales(normalized)[0] ?? DEFAULT_LOCALE;
    } catch {
      canonical = DEFAULT_LOCALE;
    }
  }
  return {
    locale: canonical,
    messages: findMessages(canonical),
  };
}

function withoutControl(value) {
  return value.replace(/[\u0000-\u0020\u007f]/g, '');
}
function safeUrl(value, image = false) {
  if (!value) return void 0;
  const normalized = withoutControl(value);
  if (/^(?:javascript|vbscript):/i.test(normalized)) return void 0;
  if (
    /^data:/i.test(normalized) &&
    !(image && /^data:image\//i.test(normalized))
  )
    return void 0;
  return value;
}
function playableUrl(value) {
  if (!value) return void 0;
  const normalized = withoutControl(value);
  if (/^(?:javascript|vbscript|blob):/i.test(normalized)) return void 0;
  if (/^data:/i.test(normalized) && !/^data:video\//i.test(normalized))
    return void 0;
  return value;
}

function renderRichText(context, r) {
  const resolved = resolveRenderLocale(context.locale);
  return context.h(
    'div',
    { className: 'rich-text' },
    ...transformRastElements(context, resolved, r.body)
  );
}
function transformRastElements(context, resolved, elements) {
  return elements.map((element) => transformNode(context, resolved, element));
}
function transformNode(context, resolved, element) {
  var _a;
  const { h, renderCode, renderMath } = context;
  const { messages } = resolved;
  switch (element.type) {
    case 'BlockquoteElement': {
      return h(
        'blockquote',
        {},
        ...transformRastElements(context, resolved, element.content)
      );
    }
    case 'ReferenceCardElement': {
      const heading =
        element.title && element.title.length
          ? h(
              'p',
              { className: 'rich-text-reference-title' },
              ...transformRastElements(context, resolved, element.title)
            )
          : void 0;
      const description =
        element.description && element.description.length
          ? h(
              'p',
              { className: 'rich-text-reference-description' },
              ...transformRastElements(context, resolved, element.description)
            )
          : void 0;
      const provider = element.provider
        ? h(
            'p',
            { className: 'rich-text-reference-provider' },
            element.provider
          )
        : void 0;
      return h(
        'div',
        { className: 'rich-text-reference' },
        h(
          'div',
          { className: 'rich-text-reference-body' },
          h(
            'a',
            { href: safeUrl(element.url), target: '_blank', rel: 'noreferrer' },
            heading,
            description,
            provider
          )
        )
      );
    }
    case 'AdmonitionElement': {
      const title =
        element.title && element.title.length
          ? element.title
          : [
              {
                type: 'TextElement',
                value: messages.admonition[element.kind],
                marks: [],
              },
            ];
      return h(
        'div',
        { className: 'rich-text-admonition', 'data-kind': element.kind },
        h(
          'p',
          { className: 'rich-text-admonition-title' },
          ...transformRastElements(context, resolved, title)
        ),
        ...transformRastElements(context, resolved, element.content)
      );
    }
    case 'ParagraphElement': {
      const visible = element.content.filter(
        (node) =>
          node.type !== 'BreakElement' &&
          (node.type !== 'TextElement' || node.value.trim())
      );
      const imagesOnly =
        visible.length > 0 &&
        visible.every(
          (node) => node.type === 'ImageElement' && node.role !== 'emoji'
        );
      return h(
        'p',
        imagesOnly ? { className: 'rich-text-images' } : {},
        ...transformRastElements(context, resolved, element.content)
      );
    }
    case 'ImageGalleryElement': {
      const count = element.content.length;
      return h(
        'div',
        { className: 'rich-text-gallery' },
        h(
          'label',
          { className: 'gallery-layout' },
          h('input', { type: 'checkbox' }),
          messages.galleryStackToggle
        ),
        h(
          'div',
          {
            className: 'gallery-track',
            role: 'group',
            'aria-label': messages.galleryLabel,
            'data-prev-label': messages.galleryPrev,
            'data-next-label': messages.galleryNext,
            tabIndex: 0,
          },
          ...element.content.map((image, index) =>
            h(
              'figure',
              {},
              transformNode(context, resolved, image),
              h('figcaption', {}, `${index + 1} / ${count}`)
            )
          )
        )
      );
    }
    case 'HeadingElement': {
      switch (element.level) {
        case 1: {
          return h(
            'h1',
            {},
            ...transformRastElements(context, resolved, element.content)
          );
        }
        case 2: {
          return h(
            'h2',
            {},
            ...transformRastElements(context, resolved, element.content)
          );
        }
        case 3: {
          return h(
            'h3',
            {},
            ...transformRastElements(context, resolved, element.content)
          );
        }
        case 4: {
          return h(
            'h4',
            {},
            ...transformRastElements(context, resolved, element.content)
          );
        }
        case 5: {
          return h(
            'h5',
            {},
            ...transformRastElements(context, resolved, element.content)
          );
        }
        case 6: {
          return h(
            'h6',
            {},
            ...transformRastElements(context, resolved, element.content)
          );
        }
        default: {
          throw new Error('Invalid heading level');
        }
      }
    }
    case 'MathInlineElement':
      return renderMath(h, element, false, messages.mathFallbackTitle);
    case 'MathBlockElement':
      return renderMath(h, element, true, messages.mathFallbackTitle);
    case 'CodeBlockElement': {
      return h('pre', {}, renderCode(h, element.code, element.language));
    }
    case 'TextElement': {
      if (element.marks.length > 0) {
        return element.marks.reduce((acc, mark) => {
          switch (mark.type) {
            case 'BoldMark': {
              return h('b', {}, acc);
            }
            case 'LinkMark': {
              return h('a', { href: safeUrl(mark.href) }, acc);
            }
            case 'CodeMark': {
              return h('code', {}, acc);
            }
            default: {
              return h('span', {}, acc);
            }
          }
        }, element.value);
      }
      return element.value;
    }
    case 'BreakElement': {
      return h('br', {});
    }
    case 'ImageElement': {
      const props = {
        src: safeUrl(element.url, true) ?? '',
        loading: 'lazy',
        decoding: 'async',
      };
      if (element.alt) {
        props.alt = element.alt;
      }
      if (element.title) {
        props.title = element.title;
      }
      if (element.role === 'emoji') props.className = 'rich-text-emoji';
      return h('img', props);
    }
    case 'LivePhotoElement': {
      const src = playableUrl(element.videoUrl);
      if (!src)
        return h(
          'p',
          { className: 'rich-text-images' },
          transformNode(context, resolved, element.image)
        );
      return h(
        'div',
        { className: 'live-photo-frame' },
        h('video', {
          className: 'rich-text-live-photo',
          'aria-label': element.image.alt || messages.playLivePhoto,
          title: element.image.title,
          src,
          poster: safeUrl(element.image.url, true),
          controls: true,
          playsInline: true,
          preload: 'none',
        }),
        h('span', { className: 'live-photo-badge' }, '\u25B6 LIVE')
      );
    }
    case 'VideoElement': {
      const src = playableUrl(element.url);
      const poster = safeUrl(element.poster, true);
      const watch = safeUrl(element.pageUrl);
      if (src) {
        return h('video', {
          src,
          controls: true,
          preload: 'metadata',
          ...(poster ? { poster } : {}),
        });
      }
      if (!poster && !watch) return '';
      const label =
        ((_a = element.title) == null ? void 0 : _a.trim()) ||
        messages.watchVideo;
      return h(
        'div',
        { className: 'rich-text-video' },
        ...(poster
          ? [
              h('img', {
                src: poster,
                alt: label,
                loading: 'lazy',
                decoding: 'async',
              }),
            ]
          : []),
        ...(watch
          ? [
              h(
                'p',
                {},
                h(
                  'a',
                  { href: watch, target: '_blank', rel: 'noreferrer' },
                  label
                )
              ),
            ]
          : [])
      );
    }
    case 'ListElement': {
      return h(
        element.ordered ? 'ol' : 'ul',
        {},
        ...transformRastElements(context, resolved, element.content)
      );
    }
    case 'ListItemElement': {
      return h(
        'li',
        {},
        ...transformRastElements(context, resolved, element.content)
      );
    }
    case 'TableElement': {
      return h(
        'table',
        {},
        h(
          'tbody',
          {},
          ...transformRastElements(context, resolved, element.content)
        )
      );
    }
    case 'TableRowElement': {
      return h(
        'tr',
        {},
        ...transformRastElements(context, resolved, element.content)
      );
    }
    case 'TableCellElement': {
      return h(
        'td',
        {},
        ...transformRastElements(context, resolved, element.content)
      );
    }
  }
  return '';
}

function formatDuration(seconds) {
  if (seconds === void 0 || !Number.isFinite(seconds) || seconds < 0)
    return void 0;
  const total = Math.floor(seconds);
  const pad = (value) => String(value).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours
    ? `${hours}:${pad(minutes)}:${pad(total % 60)}`
    : `${minutes}:${pad(total % 60)}`;
}
function timeLabel(date, locale) {
  if ((date == null ? void 0 : date.timestamp) === void 0)
    return { label: date == null ? void 0 : date.timeString };
  const value = new Date(date.timestamp);
  if (!Number.isFinite(value.getTime())) return { label: date.timeString };
  return {
    label: new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(value),
    dateTime: value.toISOString(),
  };
}
function authorList(author) {
  if (!author) return [];
  return Array.isArray(author) ? author : [author];
}
function avatarNode(h, author) {
  const avatar = safeUrl(author == null ? void 0 : author.avatarUrl, true);
  return avatar
    ? h('img', {
        className: 'post-avatar',
        src: avatar,
        alt: '',
        loading: 'lazy',
      })
    : h(
        'span',
        {
          className: 'post-avatar post-avatar-fallback',
          'aria-hidden': true,
        },
        Array.from((author == null ? void 0 : author.name) ?? '\xB7')[0]
      );
}
function articleByline(h, article, locale) {
  const authors = authorList(article.author);
  const date = timeLabel(article.date, locale);
  if (!authors.length && !date.label) return null;
  return h(
    'header',
    { className: 'post-header article-byline' },
    ...authors.map((author) => avatarNode(h, author)),
    h(
      'div',
      { className: 'post-identity' },
      h(
        'div',
        { className: 'post-name-row' },
        ...authors.map((author) =>
          author.name
            ? h(
                'a',
                { className: 'post-author', href: safeUrl(author.url) },
                author.name
              )
            : null
        )
      ),
      date.label
        ? h(
            'time',
            { className: 'post-date', dateTime: date.dateTime },
            date.label
          )
        : null
    )
  );
}
function renderWebpage(context, document) {
  const { h } = context;
  const { locale, messages } = resolveRenderLocale(context.locale);
  const post = (value, primary2 = false) => {
    var _a;
    const author = value.author;
    const source = safeUrl(value.pageUrl);
    const date = timeLabel(value.date, locale);
    const dateLabel = date.label;
    return h(
      'section',
      {
        className: primary2
          ? 'discussion-post discussion-primary'
          : 'discussion-post',
        ...(primary2 ? { 'aria-label': messages.primaryPost } : {}),
      },
      author || dateLabel || source || primary2
        ? h(
            'header',
            { className: 'post-header' },
            avatarNode(h, author),
            h(
              'div',
              { className: 'post-identity' },
              h(
                'div',
                { className: 'post-name-row' },
                (author == null ? void 0 : author.name)
                  ? h(
                      'a',
                      { className: 'post-author', href: safeUrl(author.url) },
                      author.name
                    )
                  : null,
                primary2
                  ? h(
                      'span',
                      { className: 'post-primary-label' },
                      messages.primaryPost
                    )
                  : null
              ),
              dateLabel
                ? h(
                    'time',
                    {
                      className: 'post-date',
                      dateTime: date.dateTime,
                    },
                    dateLabel
                  )
                : null
            ),
            source
              ? h(
                  'a',
                  {
                    className: 'post-source',
                    href: source,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                  },
                  messages.viewOriginal,
                  h('span', { 'aria-hidden': true }, ' \u2197')
                )
              : null
          )
        : null,
      h(
        'div',
        { className: 'post-body' },
        renderRichText(context, value.content)
      ),
      !primary2 && ((_a = value.children) == null ? void 0 : _a.length)
        ? h(
            'div',
            { className: 'post-replies' },
            ...value.children.map((value2) => post(value2))
          )
        : null
    );
  };
  const video = document.video;
  const videoAuthors = video
    ? Array.isArray(video.author)
      ? video.author
      : video.author
      ? [video.author]
      : []
    : [];
  const videoDate = timeLabel(video == null ? void 0 : video.date, locale);
  const duration = formatDuration(
    video == null ? void 0 : video.durationSeconds
  );
  const poster = safeUrl(video == null ? void 0 : video.posterUrl, true);
  const videoSource = safeUrl(video == null ? void 0 : video.pageUrl);
  const discussion = document.discussion;
  const primary =
    !document.article && !document.video
      ? discussion == null
        ? void 0
        : discussion.posts[0]
      : void 0;
  const replies = primary
    ? [...(primary.children ?? []), ...discussion.posts.slice(1)]
    : (discussion == null ? void 0 : discussion.posts) ?? [];
  return h(
    'div',
    {},
    document.article
      ? h(
          'article',
          { className: 'reader-article' },
          h('h1', {}, document.article.title),
          articleByline(h, document.article, locale),
          renderRichText(context, document.article.content),
          ...(document.article.supplements ?? []).map((supplement) => {
            const date = timeLabel(supplement.date, locale);
            return h(
              'section',
              { className: 'article-supplement' },
              supplement.title ? h('h2', {}, supplement.title) : null,
              date.label
                ? h(
                    'time',
                    { className: 'post-date', dateTime: date.dateTime },
                    date.label
                  )
                : null,
              renderRichText(context, supplement.content)
            );
          })
        )
      : null,
    document.video
      ? h(
          'article',
          { className: 'reader-article reader-video' },
          h('h1', {}, document.video.title),
          h(
            'div',
            { className: 'video-meta' },
            ...videoAuthors.map((author) =>
              h(
                'a',
                { className: 'video-author', href: safeUrl(author.url) },
                author.name
              )
            ),
            videoDate.label
              ? h(
                  'time',
                  { className: 'video-date', dateTime: videoDate.dateTime },
                  videoDate.label
                )
              : null,
            duration
              ? h('span', { className: 'video-duration' }, duration)
              : null,
            videoSource
              ? h(
                  'a',
                  {
                    className: 'video-source',
                    href: videoSource,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                  },
                  messages.viewOriginalVideo,
                  h('span', { 'aria-hidden': true }, ' \u2197')
                )
              : null
          ),
          poster
            ? h('img', {
                className: 'video-poster',
                src: poster,
                alt: '',
                loading: 'lazy',
              })
            : null,
          document.video.description
            ? renderRichText(context, document.video.description)
            : null
        )
      : null,
    discussion
      ? h(
          'section',
          { className: 'discussion' },
          discussion.title ? h('h2', {}, discussion.title) : null,
          primary ? post(primary, true) : null,
          replies.length
            ? h(
                'section',
                {
                  className: 'discussion-replies',
                  'aria-label': messages.replies,
                },
                ...replies.map((value) => post(value))
              )
            : null
        )
      : null
  );
}

const createElement = h;
const context = {
  // Only ancestors of a code block or formula need to wait for a child.
  h(tag, props, ...children) {
    if (children.some((child) => child instanceof Promise))
      return Promise.all(children).then((resolved) =>
        createElement(tag, props, ...resolved)
      );
    return createElement(tag, props, ...children);
  },
  renderCode: async (...args) =>
    (await import('./chunks/570b0b7d9155823b.mjs')).renderCode(...args),
  renderMath: async (...args) =>
    (await import('./chunks/4bed434ad7220378.mjs')).renderMath(...args),
};
async function render(document, options) {
  if (typeof globalThis.document !== 'undefined')
    enableLivePhotos(globalThis.document);
  const renderContext = (options == null ? void 0 : options.locale)
    ? { ...context, locale: options.locale }
    : context;
  const tree =
    'type' in document
      ? renderRichText(renderContext, document)
      : renderWebpage(renderContext, document);
  return renderToString(await tree);
}

export { render };
