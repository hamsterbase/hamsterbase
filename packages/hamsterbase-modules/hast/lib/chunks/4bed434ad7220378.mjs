import katex from 'katex';

function renderLayout(h, node) {
  if (typeof node === 'string') return node;
  if (!['span', 'svg', 'path'].includes(node.tag)) return null;
  const props = {};
  const attrs = node.attributes;
  if (attrs.class) props.className = attrs.class;
  const style = {};
  for (const declaration of (attrs.style ?? '').split(';')) {
    const [key, value] = declaration.split(':').map((part) => part.trim());
    if (!key || !value) continue;
    if (
      /^(height|width|min-width|vertical-align|top|left|bottom|margin-right|margin-left|padding-left|border-bottom-width|border-right-width|border-top-width)$/.test(
        key
      ) &&
      /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:em|ex|px|%)?$/.test(value)
    )
      style[key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] =
        value;
    if (key === 'position' && ['relative', 'absolute'].includes(value))
      style.position = value;
  }
  props.style = style;
  if (node.tag === 'svg') {
    for (const key of ['width', 'height', 'viewBox', 'preserveAspectRatio'])
      if (attrs[key]) props[key] = attrs[key];
  }
  if (node.tag === 'path' && attrs.d) props.d = attrs.d;
  return h(
    node.tag,
    props,
    ...node.content.map((child) => renderLayout(h, child))
  );
}
function renderMath(
  h,
  source,
  displayMode,
  fallbackTitle = '\u516C\u5F0F\u65E0\u6CD5\u6E32\u67D3\uFF0C\u663E\u793A\u539F\u59CB LaTeX'
) {
  const tag = displayMode ? 'div' : 'span';
  const className = displayMode ? 'math-block' : 'math-inline';
  if (source.layout) {
    const content = h(
      'span',
      { className: 'katex' },
      renderLayout(h, source.layout)
    );
    return h(
      tag,
      { className },
      displayMode ? h('span', { className: 'katex-display' }, content) : content
    );
  }
  const latex = source.latex ?? '';
  try {
    const html = katex.renderToString(latex, {
      displayMode,
      output: 'htmlAndMathml',
      throwOnError: true,
      trust: false,
      strict: 'ignore',
      maxSize: 20,
      maxExpand: 1e3,
    });
    return h(tag, {
      className,
      'data-latex': latex,
      dangerouslySetInnerHTML: { __html: html },
    });
  } catch {
    return h(
      tag,
      {
        className: `${className} math-fallback`,
        title: fallbackTitle,
      },
      latex
    );
  }
}

export { renderMath };
