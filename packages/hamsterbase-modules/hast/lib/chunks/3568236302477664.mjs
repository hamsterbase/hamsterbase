const rule = {
  parse: ({ content }) => {
    if (!content.query('h1.entry-title') || !content.query('.entry-content'))
      return null;
    const title = content.query('h1.entry-title').text();
    const contentBody = content.query('.entry-content');
    return {
      article: {
        title,
        content: {
          html: contentBody,
        },
      },
    };
  },
};

export { rule };
