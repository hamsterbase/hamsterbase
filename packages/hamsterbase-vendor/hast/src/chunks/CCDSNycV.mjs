import { converted, unmatched } from './DJKkm-t9.mjs';
import { blocks, boldMark } from './CU85co_V.mjs';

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
