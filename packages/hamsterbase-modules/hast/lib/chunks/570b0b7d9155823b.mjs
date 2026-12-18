import { createLowlight, common } from 'lowlight';

const highlighter = createLowlight(common);
function renderToken(h, node) {
  var _a;
  if (node.type === 'text') return node.value;
  if (node.type !== 'element') return '';
  return h(
    'span',
    {
      className:
        (_a = node.properties.className) == null ? void 0 : _a.join(' '),
    },
    ...node.children.map((child) => renderToken(h, child))
  );
}
function renderCode(h, code, language) {
  const name =
    language == null
      ? void 0
      : language
          .trim()
          .toLowerCase()
          .replace(/^language-/, '');
  const props = { className: name ? `language-${name}` : void 0 };
  if (code.length > 1e5 || (name && !highlighter.registered(name)))
    return h('code', props, code);
  const tree = name
    ? highlighter.highlight(name, code)
    : highlighter.highlightAuto(code);
  if (!tree.children.length) return h('code', props, code);
  return h(
    'code',
    {
      className: ['hljs', name ? `language-${name}` : void 0]
        .filter(Boolean)
        .join(' '),
    },
    ...tree.children.map((node) => renderToken(h, node))
  );
}

export { renderCode };
