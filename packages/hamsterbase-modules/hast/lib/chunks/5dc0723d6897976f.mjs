import { blocks } from './8fd3e6c7cc86c9f6.mjs';
import { converted } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    // Draft.js uses divs for independent paragraphs instead of p elements.
    'div.story_block-text': (ctx) => converted(...blocks(ctx.children())),
  },
};

export { rule };
