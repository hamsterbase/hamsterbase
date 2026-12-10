import { HtmlNodeType, codeBlockElement } from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    pre: ({ element }) => {
      if (!element.query(':scope > .token-line')) return unmatched();
      const lines = [];
      for (const child of element.children()) {
        if (child.nodeType !== HtmlNodeType.Element) continue;
        const node = child;
        if ((node.attr('class') ?? '').split(/\s+/).includes('token-line')) {
          lines.push(node.text().replace(/\n$/, ''));
        } else {
          for (const message of node.queryAll(
            '[class*="StaticCodeBlock_messageContainer"] > div'
          ))
            lines.push(
              message
                .text()
                .replace(/\u00a0/g, ' ')
                .trim()
            );
        }
      }
      const language = (element.attr('class') ?? '')
        .split(/\s+/)
        .find((name) => name.startsWith('language-'))
        ?.slice(9);
      return converted(codeBlockElement(lines.join('\n'), language));
    },
  },
};

export { rule };
