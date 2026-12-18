import { dropped, unmatched } from './88da03cd3e0ef7aa.mjs';

const rule = {
  handlers: {
    // Discuz hides a placeholder copy of every attachment in an `attach_<id>` span.
    span: ({ element }) =>
      (element.attr('id') ?? '').startsWith('attach_')
        ? dropped()
        : unmatched(),
    // The attachment popup repeats the file name, size and upload time.
    div: ({ element }) =>
      (element.attr('class') ?? '').split(/\s+/).includes('t_attach')
        ? dropped()
        : unmatched(),
    // A quoted post ends with a find-post icon link; its attribution text is enough.
    a: ({ element }) => {
      const href = element.attr('href') ?? '';
      return href.includes('goto=findpost') &&
        !element.text().trim() &&
        !!element.query('img')
        ? dropped()
        : unmatched();
    },
  },
};

export { rule };
