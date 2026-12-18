const rule = {
  parse: ({ content, utils }) => {
    if (
      !content.query('.blog-post-title') ||
      !content.query('.blog-post-content')
    )
      return null;
    const authorElement = content.query('.blog-post-meta__author');
    const titleElement = content.query('.blog-post-title');
    const dateElement = content.query('.blog-post-meta__date');
    const contentElement = content.query('.blog-post-content');
    return {
      article: {
        title: titleElement.text().trim(),
        content: {
          html: contentElement,
        },
        author: {
          name: authorElement.text().trim(),
        },
        date: utils.parseTime(dateElement.text()),
      },
    };
  },
};

export { rule };
