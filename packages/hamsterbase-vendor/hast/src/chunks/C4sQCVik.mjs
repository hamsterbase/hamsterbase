import { paragraphElement, textElement } from './CU85co_V.mjs';
import { converted } from './DJKkm-t9.mjs';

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
