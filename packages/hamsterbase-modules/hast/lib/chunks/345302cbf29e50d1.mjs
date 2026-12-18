import { imageElement } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    img: ({ element }) => {
      var _a, _b;
      if ((_a = element.attr('src')) == null ? void 0 : _a.trim())
        return unmatched();
      const source =
        (_b = element.attr('data-src')) == null ? void 0 : _b.trim();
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
