const rule = {
  parse: ({ content, utils }) => {
    if (
      !content.query('main[role="main"] header h1') ||
      !content.query('article section.relative')
    )
      return null;
    const main = content.query('main[role="main"]');
    const header = main.query('header');
    const title = header.query('h1').text().trim();
    const article = content.query('article');
    let authorName = '';
    const authorDts = article.queryAll('dt.sr-only');
    for (const dt of authorDts) {
      if (dt.text().trim() === 'Author') {
        const authorDl = dt.parent();
        const authorDd = authorDl.query('dd');
        const innerDl = authorDd.query('dl');
        const nameDd = innerDl.query('dd.text-navy');
        authorName = nameDd.text().trim();
        break;
      }
    }
    const contentSection = article.query('section.relative');
    const postFooter = contentSection.query('footer');
    const timeElement = postFooter.query('time');
    const dateTimeStr = timeElement.attr('datetime');
    const publishTime = utils.parseTime(
      dateTimeStr,
      'YYYY-MM-DD HH:mm:ss [UTC]'
    );
    const contentHtml = contentSection;
    return {
      article: {
        title,
        date: publishTime,
        author: {
          name: authorName,
        },
        content: {
          html: contentHtml,
        },
      },
    };
  },
};

export { rule };
