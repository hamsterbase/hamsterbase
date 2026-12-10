const rule = {
  parse: ({ content, utils }) => {
    if (
      !content.query('.email-detail__header .subject') ||
      !content.query('.email-detail__body')
    )
      return null;
    const header = content.query('.email-detail__header');
    return {
      article: {
        date: utils.parseTime(
          header.query('.byline').text().trim(),
          'MMM. DD, YYYY, hh:mm a'
        ),
        title: header.query('.subject').text().trim(),
        content: {
          html: content.query('.email-detail__body'),
        },
      },
    };
  },
};

export { rule };
