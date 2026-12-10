import { HtmlNodeType } from './8fd3e6c7cc86c9f6.mjs';

const rule = {
  parse: ({ content, url, utils }) => {
    const heading = content.query('table table td > img[alt]');
    const title = heading?.attr('alt')?.trim();
    const body = heading?.parent()?.query(':scope > font');
    if (!title || !body) return null;
    const first = body.children()[0];
    const date =
      first?.nodeType === HtmlNodeType.Text
        ? first
            .text()
            .trim()
            .match(/^[A-Z][a-z]+ \d{4}/)?.[0]
        : void 0;
    return {
      article: {
        pageUrl: url,
        title,
        content: { html: body },
        date: utils.parseTime(date, 'MMMM YYYY'),
      },
    };
  },
};

export { rule };
