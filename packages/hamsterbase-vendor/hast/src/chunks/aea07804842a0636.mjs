const rule = {
  parse: ({ content }) => {
    if (!content.query('h1') || !content.query('.markdown-content'))
      return null;
    const title = content.query('h1').text().trim();
    return {
      article: {
        title,
        content: {
          html: content.query('.markdown-content'),
        },
      },
    };
  },
};

export { rule };
