import {
  HtmlNodeType,
  breakElement,
  textElement,
} from './8fd3e6c7cc86c9f6.mjs';
import { converted, unmatched } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    span: ({ element, marks }) => {
      if (
        !(element.attr('class') ?? '').split(/\s+/).includes('desc-info-text')
      )
        return unmatched();
      if (
        element.children().some((child) => child.nodeType !== HtmlNodeType.Text)
      )
        return unmatched();
      return converted(
        ...element
          .text()
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .flatMap((line, index) =>
            index
              ? [breakElement(), textElement(line, marks)]
              : [textElement(line, marks)]
          )
      );
    },
    img: ({ element, marks }) => {
      var _a;
      const alt = (_a = element.attr('alt')) == null ? void 0 : _a.trim();
      return alt && /^\[[^\]\n]+\]$/.test(alt)
        ? converted(textElement(alt, marks))
        : unmatched();
    },
  },
};

export { rule };
