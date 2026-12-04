import { h } from 'preact';
import renderToString from 'preact-render-to-string';
import { enableLivePhotos } from './chunks/BhrVnSHc.mjs';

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

const admonitionLabels = {
  info: '\u8BF4\u660E',
  tip: '\u63D0\u793A',
  warning: '\u8B66\u544A',
  danger: '\u5371\u9669',
};
function renderRichText(context, r) {
  return context.h(
    'div',
    { className: 'rich-text' },
    ...transformRastElements(context, r.body)
  );
}
function transformRastElements(context, elements) {
  return elements.map((elements2) => transformNode(context, elements2));
}
function transformNode(context, element) {
  const { h, renderCode, renderMath } = context;
  switch (element.type) {
    case 'BlockquoteElement': {
      return h(
        'blockquote',
        {},
        ...transformRastElements(context, element.content)
      );
    }
    case 'ReferenceCardElement': {
      const heading =
        element.title && element.title.length
          ? h(
              'p',
              { className: 'rich-text-reference-title' },
              ...transformRastElements(context, element.title)
            )
          : void 0;
      const description =
        element.description && element.description.length
          ? h(
              'p',
              { className: 'rich-text-reference-description' },
              ...transformRastElements(context, element.description)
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
                value: admonitionLabels[element.kind],
                marks: [],
              },
            ];
      return h(
        'div',
        { className: 'rich-text-admonition', 'data-kind': element.kind },
        h(
          'p',
          { className: 'rich-text-admonition-title' },
          ...transformRastElements(context, title)
        ),
        ...transformRastElements(context, element.content)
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
        ...transformRastElements(context, element.content)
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
          '\u9010\u5F20\u67E5\u770B'
        ),
        h(
          'div',
          {
            className: 'gallery-track',
            role: 'group',
            'aria-label': '\u56FE\u7247\u96C6',
            tabIndex: 0,
          },
          ...element.content.map((image, index) =>
            h(
              'figure',
              {},
              transformNode(context, image),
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
            ...transformRastElements(context, element.content)
          );
        }
        case 2: {
          return h(
            'h2',
            {},
            ...transformRastElements(context, element.content)
          );
        }
        case 3: {
          return h(
            'h3',
            {},
            ...transformRastElements(context, element.content)
          );
        }
        case 4: {
          return h(
            'h4',
            {},
            ...transformRastElements(context, element.content)
          );
        }
        case 5: {
          return h(
            'h5',
            {},
            ...transformRastElements(context, element.content)
          );
        }
        case 6: {
          return h(
            'h6',
            {},
            ...transformRastElements(context, element.content)
          );
        }
        default: {
          throw new Error('Invalid heading level');
        }
      }
    }
    case 'MathInlineElement':
      return renderMath(h, element, false);
    case 'MathBlockElement':
      return renderMath(h, element, true);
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
          transformNode(context, element.image)
        );
      return h(
        'div',
        { className: 'live-photo-frame' },
        h('video', {
          className: 'rich-text-live-photo',
          'aria-label':
            element.image.alt || '\u64AD\u653E\u5B9E\u51B5\u7167\u7247',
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
      const label = element.title?.trim() || '\u67E5\u770B\u89C6\u9891';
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
        ...transformRastElements(context, element.content)
      );
    }
    case 'ListItemElement': {
      return h('li', {}, ...transformRastElements(context, element.content));
    }
    case 'TableElement': {
      return h(
        'table',
        {},
        h('tbody', {}, ...transformRastElements(context, element.content))
      );
    }
    case 'TableRowElement': {
      return h('tr', {}, ...transformRastElements(context, element.content));
    }
    case 'TableCellElement': {
      return h('td', {}, ...transformRastElements(context, element.content));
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
function timeLabel(date) {
  if (date?.timestamp === void 0) return { label: date?.timeString };
  const value = new Date(date.timestamp);
  if (!Number.isFinite(value.getTime())) return { label: date.timeString };
  return {
    label: new Intl.DateTimeFormat('zh-CN', {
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
  const avatar = safeUrl(author?.avatarUrl, true);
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
        Array.from(author?.name ?? '\xB7')[0]
      );
}
function articleByline(h, article) {
  const authors = authorList(article.author);
  const date = timeLabel(article.date);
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
  const post = (value, primary2 = false) => {
    const author = value.author;
    const source = safeUrl(value.pageUrl);
    const date = timeLabel(value.date);
    const dateLabel = date.label;
    return h(
      'section',
      {
        className: primary2
          ? 'discussion-post discussion-primary'
          : 'discussion-post',
        ...(primary2 ? { 'aria-label': '\u4E3B\u5E16' } : {}),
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
                author?.name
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
                      '\u4E3B\u5E16'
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
                  '\u67E5\u770B\u539F\u6587',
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
      !primary2 && value.children?.length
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
  const videoDate = timeLabel(video?.date);
  const duration = formatDuration(video?.durationSeconds);
  const poster = safeUrl(video?.posterUrl, true);
  const videoSource = safeUrl(video?.pageUrl);
  const discussion = document.discussion;
  const primary =
    !document.article && !document.video ? discussion?.posts[0] : void 0;
  const replies = primary
    ? [...(primary.children ?? []), ...discussion.posts.slice(1)]
    : discussion?.posts ?? [];
  return h(
    'div',
    {},
    document.article
      ? h(
          'article',
          { className: 'reader-article' },
          h('h1', {}, document.article.title),
          articleByline(h, document.article),
          renderRichText(context, document.article.content),
          ...(document.article.supplements ?? []).map((supplement) => {
            const date = timeLabel(supplement.date);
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
                  '\u67E5\u770B\u539F\u89C6\u9891',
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
                  'aria-label': '\u56DE\u590D',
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
    (await import('./chunks/75UKrIB5.mjs')).renderCode(...args),
  renderMath: async (...args) =>
    (await import('./chunks/C4-bEh_M.mjs')).renderMath(...args),
};
async function render(document) {
  if (typeof globalThis.document !== 'undefined')
    enableLivePhotos(globalThis.document);
  const tree =
    'type' in document
      ? renderRichText(context, document)
      : renderWebpage(context, document);
  return renderToString(await tree);
}

export { render };
