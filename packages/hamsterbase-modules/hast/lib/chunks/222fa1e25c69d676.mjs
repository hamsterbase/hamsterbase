import { videoElement } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    video: ({ element }) => {
      var _a;
      const url =
        element.attr('src') ??
        ((_a = element.query('source[src]')) == null ? void 0 : _a.attr('src'));
      if (!url || !/^https?:\/\//i.test(url)) return unmatched();
      return converted(
        videoElement(url, {
          poster: element.attr('poster') ?? void 0,
          title: element.attr('title') ?? void 0,
        })
      );
    },
  },
};

export { rule };
