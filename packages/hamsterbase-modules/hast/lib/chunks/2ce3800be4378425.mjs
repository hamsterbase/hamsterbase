import { imageElement, textElement, linkMark } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    iframe: ({ element, marks }) => {
      var _a, _b, _c, _d;
      const source =
        element.attr('data-hast-source-url') ?? element.attr('src');
      if (!source || !/^https?:\/\//i.test(source)) return unmatched();
      const title = element.attr('title') || '\u67E5\u770B\u89C6\u9891';
      const archive =
        (_a = element.attr('src')) == null
          ? void 0
          : _a.match(/^data:text\/html;base64,([A-Za-z0-9+/=\s]+)$/);
      let poster;
      if (archive) {
        const html = atob(archive[1]);
        const cover =
          (_b = html.match(
            /<[^>]+class="[^"]*\bytp-cued-thumbnail-overlay-image\b[^"]*"[^>]*>/
          )) == null
            ? void 0
            : _b[0];
        const style =
          (_c = cover == null ? void 0 : cover.match(/\bstyle="([^"]*)"/)) ==
          null
            ? void 0
            : _c[1]
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .replace(/&amp;/g, '&');
        poster =
          (_d =
            style == null
              ? void 0
              : style.match(/background-image:\s*url\(["']?(.*?)["']?\)/)) ==
          null
            ? void 0
            : _d[1];
      }
      return converted(
        ...(poster && /^(?:data:image\/|https?:\/\/)/i.test(poster)
          ? [imageElement(poster, { alt: title })]
          : []),
        textElement(title, [...marks, linkMark(source)])
      );
    },
  },
};

export { rule };
