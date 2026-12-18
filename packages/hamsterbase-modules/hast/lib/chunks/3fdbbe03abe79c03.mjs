import { comments } from './13a81e3197045372.mjs';

const rule = {
  parse: (context) => {
    var _a, _b, _c;
    const { content, url, utils } = context;
    const title =
      (_a = content.query('.opus-module-title__content')) == null
        ? void 0
        : _a.text().trim();
    const source = content.query('.opus-module-content');
    if (!title || !source) return null;
    const body = source.clone();
    for (const control of body.queryAll(
      '.code-block-header, .code-block-gutter, .code-block-toast'
    ))
      control.remove();
    const name =
      (_b = content.query('.opus-module-author__name')) == null
        ? void 0
        : _b.text().trim();
    const published =
      (_c = content.query('.opus-module-author__pub__text')) == null
        ? void 0
        : _c.text().trim();
    const posts = comments(content, context);
    return {
      ...(posts.length
        ? {
            discussion: {
              pageUrl: url,
              posts,
            },
          }
        : {}),
      article: {
        title,
        pageUrl: url,
        ...(name
          ? {
              author: {
                name,
              },
            }
          : {}),
        date: utils.parseTime(
          published == null
            ? void 0
            : published.replace(/年|月/g, '-').replace('\u65E5', '')
        ),
        content: {
          html: body,
        },
      },
    };
  },
};

export { rule };
