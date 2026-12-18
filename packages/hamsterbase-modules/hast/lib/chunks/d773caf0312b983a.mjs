import { blocks } from './8fd3e6c7cc86c9f6.mjs';
import { dropped, unmatched, converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    table: (ctx) => {
      if (!(ctx.element.attr('class') ?? '').split(/\s+/).includes('fatitem'))
        return unmatched();
      for (const cell of ctx.element.queryAll('td')) {
        if (
          !cell.query('.titleline, a.titlelink') &&
          !(cell.attr('class') ?? '').split(/\s+/).includes('toptext')
        )
          cell.remove();
      }
      for (const site of ctx.element.queryAll('.sitebit')) site.remove();
      return converted(...blocks(ctx.children()));
    },
    td: (ctx) => {
      const classes = (ctx.element.attr('class') ?? '').split(/\s+/);
      return classes.includes('title') || classes.includes('toptext')
        ? converted(...blocks(ctx.children()))
        : unmatched();
    },
    div: (ctx) =>
      (ctx.element.attr('class') ?? '').split(/\s+/).includes('reply')
        ? dropped()
        : unmatched(),
  },
};

export { rule };
