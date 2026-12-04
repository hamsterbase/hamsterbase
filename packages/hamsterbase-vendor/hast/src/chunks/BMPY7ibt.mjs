import { unmatched, converted } from './DJKkm-t9.mjs';
import { videoElement } from './CU85co_V.mjs';

const rule = {
  handlers: {
    video: ({ element }) => {
      const url =
        element.attr('src') ?? element.query('source[src]')?.attr('src');
      const poster = element.attr('poster') ?? void 0;
      if (!url && !poster) return unmatched();
      return converted(videoElement(url ?? void 0, { poster }));
    },
  },
};

export { rule };
