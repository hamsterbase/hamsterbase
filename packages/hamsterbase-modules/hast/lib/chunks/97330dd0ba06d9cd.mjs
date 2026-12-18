import {
  livePhotoElement,
  imageElement,
  textElement,
  blocks,
  codeMark,
  breakElement,
  imageGalleryElement,
} from './8fd3e6c7cc86c9f6.mjs';
import { converted, unmatched } from './88da03cd3e0ef7aa.mjs';

function gallery(ctx) {
  const slides = ctx
    .children()
    .filter((node) => node.type !== 'TextElement' || node.value.trim());
  if (
    !slides.length ||
    !slides.every(
      (node) => node.type === 'ImageElement' || node.type === 'LivePhotoElement'
    )
  )
    return unmatched();
  return slides.length === 1
    ? converted(...blocks(slides))
    : converted(imageGalleryElement(slides));
}
const rule = {
  handlers: {
    'img.note-content-emoji': ({ element }) => {
      const src = element.attr('src');
      return src
        ? converted(
            imageElement(src, {
              role: 'emoji',
              alt:
                element.attr('alt') || element.attr('title') || '\u8868\u60C5',
            })
          )
        : unmatched();
    },
    // Desktop captions use CSS pre-wrap, including around inline topic links.
    'span.note-text': (ctx) => {
      const nodes = ctx.children([...ctx.marks, codeMark()]).flatMap((node) => {
        if (node.type !== 'TextElement') return [node];
        const marks = node.marks.filter((mark) => mark.type !== 'CodeMark');
        return node.value
          .split(/\r\n|\r|\n/)
          .flatMap((line, index) => [
            ...(index ? [breakElement()] : []),
            ...(line ? [textElement(line, marks)] : []),
          ]);
      });
      return converted(...nodes);
    },
    'div.swiper-wrapper': gallery,
    'div.onix-carousel-inner': gallery,
    'div.comment-picture': (ctx) => converted(...blocks(ctx.children())),
    'div.picture-item-wrapper': (ctx) => converted(...blocks(ctx.children())),
    'span.topic-item': (ctx) =>
      converted(...ctx.children(), textElement(' ', ctx.marks)),
    // Live Photos store their poster in a sibling image outside the video.
    'div.live-player-wrapper': ({ element }) => {
      var _a;
      const src =
        (_a = element.query('video')) == null ? void 0 : _a.attr('src');
      const image = element.query('img.live-img');
      const poster = image == null ? void 0 : image.attr('src');
      return src && poster
        ? converted(
            livePhotoElement(
              imageElement(poster, {
                alt: (image == null ? void 0 : image.attr('alt')) ?? void 0,
                title: (image == null ? void 0 : image.attr('title')) ?? void 0,
              }),
              src
            )
          )
        : unmatched();
    },
  },
};

export { rule };
