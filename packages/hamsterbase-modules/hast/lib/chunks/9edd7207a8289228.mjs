const rule = {
  parse: ({ content, utils, report }) => {
    var _a, _b;
    if (!content.query('#header') || !content.query('[data-testid="article"]'))
      return null;
    const publishTime = utils.parseTime(
      (_a = content.query('span[data-testid="updatetime"]')) == null
        ? void 0
        : _a.text().trim(),
      'YYYY-MM-DD HH:mm'
    );
    const authorName =
      (_b = content.query('span[data-testid="author-name"]')) == null
        ? void 0
        : _b.text().trim();
    const comments = content.queryAll('.xcp-item');
    const posts = comments.map((comment) => {
      var _a2, _b2;
      const authorName2 =
        (_a2 = comment.query('.user-bar-uname')) == null
          ? void 0
          : _a2.text().trim();
      const commentContent = comment.query('.type-text');
      if (!commentContent)
        report({
          message:
            'Comment text node missing; preserved available comment text',
          incomplete: true,
        });
      const commentTime = utils.parseTime(
        (_b2 = comment.query('.time')) == null ? void 0 : _b2.text().trim(),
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
