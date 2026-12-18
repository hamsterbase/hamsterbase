const _siteText = String.fromCodePoint(121, 117, 113, 117, 101);
const rule = {
  parse: ({ content }) => {
    const document = content.query('.' + _siteText + '-doc-content');
    if (!content.query('#article-title') || !document) return null;
    return {
      article: {
        title: content.query('#article-title').text(),
        content: {
          html: document.query('.ne-viewer-body') ?? document,
        },
      },
    };
  },
};

export { rule };
