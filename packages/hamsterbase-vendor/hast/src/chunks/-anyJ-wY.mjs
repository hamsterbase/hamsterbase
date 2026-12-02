const rule = {
  parse: ({ content, utils, report }) => {
    if (!content.query('#header') || !content.query('[data-testid="article"]'))
      return null;
    const publishTime = utils.parseTime(
      content.query('span[data-testid="updatetime"]')?.text().trim(),
      'YYYY-MM-DD HH:mm'
    );
    const authorName = content
      .query('span[data-testid="author-name"]')
      ?.text()
      .trim();
    const comments = content.queryAll('.xcp-item');
    const posts = comments.map((comment) => {
      const authorName2 = comment.query('.user-bar-uname')?.text().trim();
      const commentContent = comment.query('.type-text');
      if (!commentContent)
        report({
          message:
            'Comment text node missing; preserved available comment text',
          incomplete: true,
        });
      const commentTime = utils.parseTime(
        comment.query('.time')?.text().trim(),
        'YYYY-MM-DD HH:mm'
      );
      return {
        author: authorName2 ? { name: authorName2 } : void 0,
        date: commentTime,
        content: {
          html: commentContent ?? comment,
        },
      };
    });
    return {
      article: {
        title: content.query('#header').text().trim(),
        date: publishTime,
        author: authorName ? { name: authorName } : void 0,
        content: {
          html: content.query('[data-testid="article"]'),
        },
      },
      discussion: {
        posts,
      },
    };
  },
};

export { rule };
