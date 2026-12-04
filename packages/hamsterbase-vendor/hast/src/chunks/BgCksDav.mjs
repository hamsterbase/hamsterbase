import { videoElement } from './CU85co_V.mjs';
import { unmatched, converted } from './DJKkm-t9.mjs';

const rule = {
  handlers: {
    video: ({ element }) => {
      const url =
        element.attr('src') ?? element.query('source[src]')?.attr('src');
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
