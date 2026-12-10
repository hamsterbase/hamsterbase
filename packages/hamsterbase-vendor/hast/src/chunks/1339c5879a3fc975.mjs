const rule = {
  parse: ({ content, utils }) => {
    if (
      !content.query('#content > article .episode__title') ||
      !content.query('#content > article .episode__content')
    )
      return null;
    const article = content.query('#content > article');
    const title = article.query('.episode__title').text().trim();
    const dateText = article.query('.episode__number').text().trim();
    const publishTime = utils.parseTime(
      dateText.substr(dateText.length - 12),
      // Date is the last 12 characters of the dateText
      'MMM DD, YYYY'
    );
    return {
      article: {
        title,
        date: publishTime,
        content: {
          html: article.query('.episode__content'),
        },
      },
    };
  },
};

export { rule };
