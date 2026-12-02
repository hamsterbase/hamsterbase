const rule = {
  parse: ({ content, utils }) => {
    if (!content.query('.post #title') || !content.query('.post #article'))
      return null;
    const post = content.query('.post');
    const title = post.query('#title').text().trim();
    const publishTime = utils.parseTime(
      post.query('.date').text().trim(),
      'YYYY-MM-DD'
    );
    const contentBody = post.query('#article');
    const tagElements = post.queryAll('.tags a');
    const tags = tagElements.map((tag) => {
      return {
        label: tag.text().trim(),
      };
    });
    return {
      article: {
        title,
        date: publishTime,
        content: {
          html: contentBody,
        },
        tags,
      },
    };
  },
};

export { rule };
