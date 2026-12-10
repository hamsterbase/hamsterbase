import { converted, unmatched } from './88da03cd3e0ef7aa.mjs';
import { blocks, boldMark } from './8fd3e6c7cc86c9f6.mjs';

const rule = {
  handlers: {
    span: (ctx) => {
      const classes = (ctx.element.attr('class') ?? '').split(/\s+/);
      if (classes.includes('bjh-p'))
        return converted(...blocks(ctx.children()));
      if (classes.includes('bjh-strong'))
        return converted(...ctx.children([...ctx.marks, boldMark()]));
      return unmatched();
    },
  },
};

export { rule };
