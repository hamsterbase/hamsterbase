import { codeBlockElement } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    div: ({ element }) => {
      var _a, _b;
      if (
        !(element.attr('class') ?? '')
          .split(/\s+/)
          .includes('syntaxhighlighter')
      )
        return unmatched();
      const lines = element.queryAll('td.code > .container > .line');
      if (!lines.length) return unmatched();
      const code = lines
        .map((line) => line.text().replace(/\u00a0/g, ' '))
        .join('\n');
      const language =
        (_b =
          (_a = lines[0].query('code')) == null ? void 0 : _a.attr('class')) ==
        null
          ? void 0
          : _b.trim().split(/\s+/)[0];
      return converted(codeBlockElement(code, language));
    },
  },
};

export { rule };
