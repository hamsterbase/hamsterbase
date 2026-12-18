import { HtmlNodeType } from './8fd3e6c7cc86c9f6.mjs';

const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c;
    const heading = content.query('table table td > img[alt]');
    const title =
      (_a = heading == null ? void 0 : heading.attr('alt')) == null
        ? void 0
        : _a.trim();
    const body =
      (_b = heading == null ? void 0 : heading.parent()) == null
        ? void 0
        : _b.query(':scope > font');
    if (!title || !body) return null;
    const first = body.children()[0];
    const date =
      (first == null ? void 0 : first.nodeType) === HtmlNodeType.Text
        ? (_c = first
            .text()
            .trim()
            .match(/^[A-Z][a-z]+ \d{4}/)) == null
          ? void 0
          : _c[0]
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
