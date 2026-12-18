import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';
import { videoElement } from './8fd3e6c7cc86c9f6.mjs';

const rule = {
  handlers: {
    video: ({ element }) => {
      var _a;
      const url =
        element.attr('src') ??
        ((_a = element.query('source[src]')) == null ? void 0 : _a.attr('src'));
      const poster = element.attr('poster') ?? void 0;
      if (!url && !poster) return unmatched();
      return converted(videoElement(url ?? void 0, { poster }));
    },
  },
};

export { rule };
