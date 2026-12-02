import { unmatched, converted } from './DJKkm-t9.mjs';
import { videoElement } from './BIiLxZOI.mjs';

const _siteText = String.fromCodePoint(
  98,
  108,
  111,
  111,
  109,
  98,
  101,
  114,
  103,
  46,
  99,
  111,
  109
);
const rule = {
  handlers: {
    div: ({ element }) => {
      if (!element.attr('class')?.split(/\s+/).includes('video-wrapper'))
        return unmatched();
      const poster = element.query('video[poster]')?.attr('poster');
      const permalink = element
        .query('.blvs-share-overlay__embed-input--permalink')
        ?.attr('value');
      if (!poster && !permalink) return unmatched();
      return converted(
        videoElement(void 0, {
          ...(poster
            ? {
                poster,
              }
            : {}),
          ...(permalink
            ? {
                pageUrl: new URL(permalink, 'https://www.' + _siteText).href,
              }
            : {}),
        })
      );
    },
  },
};

export { rule };
