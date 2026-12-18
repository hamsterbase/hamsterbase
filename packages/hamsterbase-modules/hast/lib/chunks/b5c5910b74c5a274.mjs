const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d, _e, _f;
    const answerId =
      (_a = /^\/question\/\d+\/answer\/(\d+)\/?$/.exec(
        new URL(url).pathname
      )) == null
        ? void 0
        : _a[1];
    if (!answerId) return null;
    const answer = content.query(`.AnswerItem[name="${answerId}"]`);
    const body =
      answer == null ? void 0 : answer.query('.RichContent-inner .RichText');
    const title =
      (_b = content.query('.QuestionHeader-title')) == null
        ? void 0
        : _b.text().trim();
    if (!answer || !body || !title) return null;
    const authorInfo = answer.query('.AuthorInfo');
    const name =
      (_c =
        authorInfo == null
          ? void 0
          : authorInfo.query('meta[itemprop="name"]')) == null
        ? void 0
        : _c.attr('content');
    const profile =
      (_d =
        authorInfo == null
          ? void 0
          : authorInfo.query('meta[itemprop="url"]')) == null
        ? void 0
        : _d.attr('content');
    const avatarUrl =
      (_e =
        authorInfo == null
          ? void 0
          : authorInfo.query('meta[itemprop="image"]')) == null
        ? void 0
        : _e.attr('content');
    const published =
      (_f = answer.query('meta[itemprop="dateCreated"]')) == null
        ? void 0
        : _f.attr('content');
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
