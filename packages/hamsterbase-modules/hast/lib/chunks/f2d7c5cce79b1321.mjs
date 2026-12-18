import { paragraphElement, textElement } from './8fd3e6c7cc86c9f6.mjs';
import { converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    pre: ({ element, marks }) => {
      const lines = [];
      let current = '';
      const flush = () => {
        const value = current.trim();
        if (value) lines.push(value);
        current = '';
      };
      for (const child of element.children()) {
        if (!('nodeName' in child)) {
          child
            .text()
            .split(/\r?\n/)
            .forEach((part, index) => {
              if (index) flush();
              current += part;
            });
        } else if (['br', 'p'].includes(child.nodeName.toLowerCase())) {
          flush();
          current += child.text();
          flush();
        } else {
          current += child.text();
        }
      }
      flush();
      return converted(
        ...lines.map((line) => paragraphElement([textElement(line, marks)]))
      );
    },
  },
};

export { rule };
