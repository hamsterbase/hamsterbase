var ExtensionPreprocessingJS = {
  run: function (request) {
    request.completionFunction({ href: window.location.href, title: document.title });
  },
};
