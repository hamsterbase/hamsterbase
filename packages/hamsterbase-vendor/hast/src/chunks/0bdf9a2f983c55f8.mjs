const rule = {
  parse: ({ content, url, utils }) => {
    const intro = content.query('[class*="MarkdownLayout_intro__"]');
    const title = intro?.query('h1')?.text().trim();
    const body = content.query('.markdown');
    if (!title || !body) return null;
    const name = intro
      ?.query('[class*="PostDetails_author__"] [class*="PostDetails_value__"]')
      ?.text()
      .trim();
    return {
      article: {
        pageUrl: url,
        title,
        content: { html: body },
        ...(name ? { author: { name } } : {}),
        date: utils.parseTime(
          intro
            ?.query(
              '[class*="PostDetails_date__"] [class*="PostDetails_value__"]'
            )
            ?.text()
            .trim()
        ),
      },
    };
  },
};

export { rule };
