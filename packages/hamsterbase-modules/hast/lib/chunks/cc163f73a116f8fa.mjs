const _siteText2 = String.fromCodePoint(109, 101, 100, 105, 117, 109);
const _siteText = String.fromCodePoint(110, 111, 116, 105, 111, 110);
const rule = {
  parse: ({ content, utils }) => {
    if (
      !content.query('h1 span span.font-semibold') ||
      !content.query('.custom-' + _siteText + ' main.' + _siteText)
    )
      return null;
    const authorInfoBox = content.query('.mb-8.flex.items-center');
    const authorName = authorInfoBox
      .query('p.text-base.font-' + _siteText2 + '.text-gray-900')
      .text()
      .trim();
    const authorAvatarUrl = authorInfoBox.query('img').attr('src');
    const date = authorInfoBox
      .query('.flex.space-x-1.text-sm.text-gray-500')
      .text()
      .trim();
    const title = content.query('h1 span span.font-semibold').text().trim();
    return {
      article: {
        title,
        author: {
          name: authorName,
          avatarUrl: authorAvatarUrl ?? void 0,
        },
        content: {
          html: content.query(
            '.custom-' +
              _siteText +
              ' main.' +
              _siteText +
              '.light-mode.' +
              _siteText +
              '-page.' +
              _siteText +
              '-block-8ae43ff51a7a46dbaa0638b78e8c241c.prose.prose-stone.max-w-full.flex-auto'
          ),
        },
        date: utils.parseTime(date, 'MMM D, yyyy'),
      },
    };
  },
};

export { rule };
