import { codeBlockElement } from './BIiLxZOI.mjs';
import { unmatched, converted } from './DJKkm-t9.mjs';

const rule = {
  handlers: {
    div: ({ element }) => {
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
      const language = lines[0]
        .query('code')
        ?.attr('class')
        ?.trim()
        .split(/\s+/)[0];
      return converted(codeBlockElement(code, language));
    },
  },
};

export { rule };
