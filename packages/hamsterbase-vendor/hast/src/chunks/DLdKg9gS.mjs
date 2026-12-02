const rule = {
  parse: ({ content, utils }) => {
    if (!content.query('.title-group h1.p-name') || !content.query('#content'))
      return null;
    const title = content
      .query('.title-group')
      .query('h1.p-name')
      .text()
      .trim();
    const publishTime = utils.parseTime(
      content.query('p.meta time.dt-published').attr('datetime'),
      'YYYY-MM-DDTHH:mm:ss.SSSZ'
    );
    return {
      article: {
        title,
        date: publishTime,
        content: {
          html: content.query('#content'),
        },
      },
    };
  },
};

export { rule };
