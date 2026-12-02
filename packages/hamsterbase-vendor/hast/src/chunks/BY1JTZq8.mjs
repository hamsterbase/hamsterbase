import { blocks } from './BIiLxZOI.mjs';
import { converted } from './DJKkm-t9.mjs';

const rule = {
  handlers: {
    // Draft.js uses divs for independent paragraphs instead of p elements.
    'div.story_block-text': (ctx) => converted(...blocks(ctx.children())),
  },
};

export { rule };
