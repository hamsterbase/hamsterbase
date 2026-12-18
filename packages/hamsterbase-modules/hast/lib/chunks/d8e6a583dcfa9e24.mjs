import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';
import { videoElement } from './8fd3e6c7cc86c9f6.mjs';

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
      var _a, _b, _c;
      if (
        !((_a = element.attr('class')) == null
          ? void 0
          : _a.split(/\s+/).includes('video-wrapper'))
      )
        return unmatched();
      const poster =
        (_b = element.query('video[poster]')) == null
          ? void 0
          : _b.attr('poster');
      const permalink =
        (_c = element.query('.blvs-share-overlay__embed-input--permalink')) ==
        null
          ? void 0
          : _c.attr('value');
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
