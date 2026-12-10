import { comments } from './13a81e3197045372.mjs';

const rule = {
  parse: (context) => {
    const { content, url, utils } = context;
    const title = content.query('.opus-module-title__content')?.text().trim();
    const source = content.query('.opus-module-content');
    if (!title || !source) return null;
    const body = source.clone();
    for (const control of body.queryAll(
      '.code-block-header, .code-block-gutter, .code-block-toast'
    ))
      control.remove();
    const name = content.query('.opus-module-author__name')?.text().trim();
    const published = content
      .query('.opus-module-author__pub__text')
      ?.text()
      .trim();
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
          published?.replace(/年|月/g, '-').replace('\u65E5', '')
        ),
        content: {
          html: body,
        },
      },
    };
  },
};

export { rule };
