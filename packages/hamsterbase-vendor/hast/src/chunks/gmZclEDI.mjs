const rule = {
  parse: ({ content, utils }) => {
    if (
      !content.query('#img-content #activity-name') ||
      !content.query('#img-content #js_content')
    )
      return null;
    const article = content.query('#img-content');
    const title = article.query('#activity-name').text().trim();
    const publishTime = utils.parseTime(
      article.query('#publish_time').text().trim(),
      'YYYY-MM-DD HH:mm'
    );
    const authorName = article.query('.rich_media_meta_text').text().trim();
    const contentBody = article.query('#js_content');
    return {
      article: {
        title,
        date: publishTime,
        author: {
          name: authorName,
        },
        content: {
          html: contentBody,
        },
      },
    };
  },
};

export { rule };
