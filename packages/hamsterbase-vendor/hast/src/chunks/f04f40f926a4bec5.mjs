import {
  codeMark,
  breakElement,
  textElement,
  blockquoteElement,
  blocks,
} from './8fd3e6c7cc86c9f6.mjs';
import { unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    pre: (ctx) => {
      if (!ctx.element.query('img')) return unmatched();
      const nodes = ctx.children([...ctx.marks, codeMark()]).flatMap((node) => {
        if (node.type !== 'TextElement') return [node];
        const marks = node.marks.filter((mark) => mark.type !== 'CodeMark');
        return node.value
          .split(/\r\n|\r|\n/)
          .flatMap((line, index) => [
            ...(index ? [breakElement()] : []),
            ...(line ? [textElement(line, marks)] : []),
          ]);
      });
      return converted(blockquoteElement(blocks(nodes)));
    },
  },
};

export { rule };
