const rule = {
  parse: ({ content, utils }) => {
    if (!content.query('.art-hd h1') || !content.query('.content td'))
      return null;
    const author = content.query('.art-info').query('.author');
    const titleClone = content.query('.art-hd').query('h1').clone();
    titleClone.query('.sf-hidden')?.remove();
    return {
      article: {
        title: titleClone.text(),
        content: {
          html: content.query('.content').query('td'),
        },
        author: {
          name: author.query('a').text(),
          url: author.query('a').attr('href'),
        },
        date: utils.parseTime(
          content.query('.art-info').query('.pubtime').text(),
          'YYYY-MM-DD HH:mm'
        ),
      },
    };
  },
};

export { rule };
