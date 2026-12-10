const rule = {
  parse: ({ content, url, utils }) => {
    if (!/^\/question\/\d+\/?$/.test(new URL(url).pathname)) return null;
    const title = content.query('.QuestionHeader-title')?.text().trim();
    if (!title) return null;
    const description = content.query('.QuestionRichText');
    const posts = [];
    for (const answer of content.queryAll('.AnswerItem')) {
      const body = answer.query('.RichContent-inner .RichText');
      if (!body) continue;
      const profile = answer.query('.AuthorInfo');
      const name =
        profile?.query('meta[itemprop="name"]')?.attr('content') ??
        profile?.query('.AuthorInfo-name')?.text().trim();
      const href = profile?.query('meta[itemprop="url"]')?.attr('content');
      const id = answer.attr('name');
      posts.push({
        ...(id ? { pageUrl: `${url.replace(/\/$/, '')}/answer/${id}` } : {}),
        ...(name
          ? {
              author: {
                name,
                ...(href ? { url: new URL(href, url).href } : {}),
              },
            }
          : {}),
        date: utils.parseTime(
          answer.query('meta[itemprop="dateCreated"]')?.attr('content') ??
            void 0
        ),
        content: { html: body },
      });
    }
    if (!posts.length) return null;
    return {
      ...(description
        ? { article: { title, pageUrl: url, content: { html: description } } }
        : {}),
      discussion: { pageUrl: url, ...(description ? {} : { title }), posts },
    };
  },
};

export { rule };
