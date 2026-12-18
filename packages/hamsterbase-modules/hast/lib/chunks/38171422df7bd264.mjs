const rule = {
  parse: ({ content, url, utils }) => {
    var _a, _b, _c, _d, _e;
    if (!/^\/question\/\d+\/?$/.test(new URL(url).pathname)) return null;
    const title =
      (_a = content.query('.QuestionHeader-title')) == null
        ? void 0
        : _a.text().trim();
    if (!title) return null;
    const description = content.query('.QuestionRichText');
    const posts = [];
    for (const answer of content.queryAll('.AnswerItem')) {
      const body = answer.query('.RichContent-inner .RichText');
      if (!body) continue;
      const profile = answer.query('.AuthorInfo');
      const name =
        ((_b =
          profile == null ? void 0 : profile.query('meta[itemprop="name"]')) ==
        null
          ? void 0
          : _b.attr('content')) ??
        ((_c = profile == null ? void 0 : profile.query('.AuthorInfo-name')) ==
        null
          ? void 0
          : _c.text().trim());
      const href =
        (_d =
          profile == null ? void 0 : profile.query('meta[itemprop="url"]')) ==
        null
          ? void 0
          : _d.attr('content');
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
          ((_e = answer.query('meta[itemprop="dateCreated"]')) == null
            ? void 0
            : _e.attr('content')) ?? void 0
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
