import { imageElement, textElement, linkMark } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    iframe: ({ element, marks }) => {
      const source =
        element.attr('data-hast-source-url') ?? element.attr('src');
      if (!source || !/^https?:\/\//i.test(source)) return unmatched();
      const title = element.attr('title') || '\u67E5\u770B\u89C6\u9891';
      const archive = element
        .attr('src')
        ?.match(/^data:text\/html;base64,([A-Za-z0-9+/=\s]+)$/);
      let poster;
      if (archive) {
        const html = atob(archive[1]);
        const cover = html.match(
          /<[^>]+class="[^"]*\bytp-cued-thumbnail-overlay-image\b[^"]*"[^>]*>/
        )?.[0];
        const style = cover
          ?.match(/\bstyle="([^"]*)"/)?.[1]
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&');
        poster = style?.match(
          /background-image:\s*url\(["']?(.*?)["']?\)/
        )?.[1];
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
