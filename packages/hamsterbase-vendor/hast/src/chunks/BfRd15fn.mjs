const rule = {
  parse: ({ content, url, utils }) => {
    const answerId = /^\/question\/\d+\/answer\/(\d+)\/?$/.exec(
      new URL(url).pathname
    )?.[1];
    if (!answerId) return null;
    const answer = content.query(`.AnswerItem[name="${answerId}"]`);
    const body = answer?.query('.RichContent-inner .RichText');
    const title = content.query('.QuestionHeader-title')?.text().trim();
    if (!answer || !body || !title) return null;
    const authorInfo = answer.query('.AuthorInfo');
    const name = authorInfo?.query('meta[itemprop="name"]')?.attr('content');
    const profile = authorInfo?.query('meta[itemprop="url"]')?.attr('content');
    const avatarUrl = authorInfo
      ?.query('meta[itemprop="image"]')
      ?.attr('content');
    const published = answer
      .query('meta[itemprop="dateCreated"]')
      ?.attr('content');
    return {
      article: {
        title,
        pageUrl: url,
        ...(name
          ? {
              author: {
                name,
                ...(profile ? { url: new URL(profile, url).href } : {}),
                ...(avatarUrl ? { avatarUrl } : {}),
              },
            }
          : {}),
        date: utils.parseTime(published ?? void 0),
        content: { html: body },
      },
    };
  },
};

export { rule };
