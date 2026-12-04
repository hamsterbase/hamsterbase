import { imageElement } from './CU85co_V.mjs';
import { unmatched, converted } from './DJKkm-t9.mjs';

const rule = {
  handlers: {
    img: ({ element }) => {
      if (element.attr('src')?.trim()) return unmatched();
      const source = element.attr('data-src')?.trim();
      if (!source || !/^https?:\/\//i.test(source)) return unmatched();
      return converted(
        imageElement(source, {
          alt: element.attr('alt') ?? void 0,
          title: element.attr('title') ?? void 0,
        })
      );
    },
  },
};

export { rule };
