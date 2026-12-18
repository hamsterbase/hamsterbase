import dayjs from 'dayjs';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

var HtmlNodeType = /* @__PURE__ */ ((HtmlNodeType2) => {
  HtmlNodeType2[(HtmlNodeType2['Element'] = 1)] = 'Element';
  HtmlNodeType2[(HtmlNodeType2['Text'] = 3)] = 'Text';
  return HtmlNodeType2;
})(HtmlNodeType || {});

class DomHtmlText {
  constructor(node) {
    this.node = node;
  }
  node;
  nodeType = HtmlNodeType.Text;
  text() {
    return this.node.nodeValue ?? '';
  }
}
class DomHtmlElement {
  constructor(node) {
    this.node = node;
  }
  node;
  nodeType = HtmlNodeType.Element;
  get nodeName() {
    return this.node.nodeName;
  }
  attr(att) {
    return this.node.getAttribute(att);
  }
  text() {
    return this.node.textContent ?? '';
  }
  remove() {
    this.node.remove();
  }
  query(selector) {
    const e = this.node.querySelector(selector);
    if (e) {
      return new DomHtmlElement(e);
    }
    return null;
  }
  clone() {
    return new DomHtmlElement(this.node.cloneNode(true));
  }
  queryAll(selector) {
    return Array.from(this.node.querySelectorAll(selector)).map(
      (e) => new DomHtmlElement(e)
    );
  }
  parent() {
    const e = this.node.parentElement;
    if (e) {
      return new DomHtmlElement(e);
    }
    return null;
  }
  children() {
    return Array.from(this.node.childNodes)
      .map((e) => {
        if (e.nodeType === HtmlNodeType.Text) {
          return new DomHtmlText(e);
        }
        if (e.nodeType === HtmlNodeType.Element) {
          return new DomHtmlElement(e);
        }
        return null;
      })
      .filter((o) => !!o);
  }
  html() {
    return this.node.outerHTML;
  }
}
function readonlyHtmlElement(element) {
  const wrap = (value) => (value ? readonlyHtmlElement(value) : null);
  return Object.freeze({
    nodeType: element.nodeType,
    nodeName: element.nodeName,
    attr: (name) => element.attr(name),
    text: () => element.text(),
    html: () => element.html(),
    clone: () => element.clone(),
    query: (selector) => wrap(element.query(selector)),
    queryAll: (selector) => element.queryAll(selector).map(readonlyHtmlElement),
    parent: () => wrap(element.parent()),
    children: () =>
      element
        .children()
        .map((child) =>
          child.nodeType === HtmlNodeType.Text
            ? Object.freeze({
                nodeType: child.nodeType,
                text: () => child.text(),
              })
            : readonlyHtmlElement(child)
        ),
  });
}

const expandedRoots = /* @__PURE__ */ new WeakSet();
const htmlNamespace = 'http://www.w3.org/1999/xhtml';
function isHtml(element, name) {
  return element.namespaceURI === htmlNamespace && element.localName === name;
}
function shadowTemplate(element) {
  if (!isHtml(element, 'template')) return false;
  const mode =
    element.getAttribute('shadowrootmode') ??
    element.getAttribute('shadowmode');
  return (
    (mode == null ? void 0 : mode.toLowerCase()) === 'open' ||
    (mode == null ? void 0 : mode.toLowerCase()) === 'closed'
  );
}
function expandShadowDom(root) {
  const visit = (element) => {
    if (isHtml(element, 'template')) return;
    const native = element.shadowRoot;
    const template = Array.from(element.children).find(shadowTemplate);
    const shadow =
      native && !expandedRoots.has(native)
        ? native
        : !native
        ? template == null
          ? void 0
          : template.content
        : void 0;
    if (shadow) {
      const light = Array.from(element.childNodes).filter(
        (node) =>
          node !== template && (node.nodeType === 1 || node.nodeType === 3)
      );
      const slots = Array.from(shadow.querySelectorAll('slot')).filter((slot) =>
        isHtml(slot, 'slot')
      );
      const assignments = /* @__PURE__ */ new Map();
      const names = /* @__PURE__ */ new Set();
      for (const slot of slots) {
        const name = slot.getAttribute('name') ?? '';
        assignments.set(
          slot,
          native
            ? Array.from(slot.assignedNodes())
            : names.has(name)
            ? []
            : light.filter(
                (node) =>
                  (node.nodeType === 1
                    ? node.getAttribute('slot') ?? ''
                    : '') === name
              )
        );
        names.add(name);
      }
      for (const slot of slots.reverse()) {
        const assigned = assignments.get(slot);
        slot.replaceWith(
          ...(assigned.length ? assigned : Array.from(slot.childNodes))
        );
      }
      element.replaceChildren(...Array.from(shadow.childNodes));
      if (native) expandedRoots.add(native);
    }
    for (const child of Array.from(element.children)) visit(child);
  };
  if (root.nodeType === 1) visit(root);
  else for (const child of Array.from(root.children)) visit(child);
}

function normalizeHost(host) {
  return host.toLowerCase().replace(/^www\./, '');
}
function compareRules(a, b) {
  const ranks = { swast: 0, templates: 0, components: 1, base: 2 };
  return (
    ranks[a.kind] - ranks[b.kind] ||
    (a.meta.order ?? 0) - (b.meta.order ?? 0) ||
    a.id.localeCompare(b.id, 'en')
  );
}

function textElement(value, marks) {
  return {
    type: 'TextElement',
    value,
    marks,
  };
}
function breakElement() {
  return {
    type: 'BreakElement',
  };
}
function boldMark() {
  return {
    type: 'BoldMark',
  };
}
function codeMark() {
  return {
    type: 'CodeMark',
  };
}
function linkMark(href) {
  return {
    type: 'LinkMark',
    href,
  };
}
function headingElement(level, content) {
  return {
    type: 'HeadingElement',
    level,
    content,
  };
}
function blockquoteElement(content) {
  return {
    type: 'BlockquoteElement',
    content,
  };
}
function admonitionElement(kind, content, title) {
  return {
    type: 'AdmonitionElement',
    kind,
    content,
    ...{},
  };
}
function referenceCardElement(url, fields) {
  return {
    type: 'ReferenceCardElement',
    url,
    ...fields,
  };
}
function richTextDocument(body) {
  return {
    type: 'RichTextDocument',
    body,
  };
}
function paragraphElement(content) {
  return {
    type: 'ParagraphElement',
    content,
  };
}
function codeBlockElement(code, language) {
  return {
    type: 'CodeBlockElement',
    code,
    language,
  };
}
function listElement(content, ordered) {
  return {
    type: 'ListElement',
    content,
    ordered,
  };
}
function listItemElement(content) {
  return {
    type: 'ListItemElement',
    content,
  };
}
function tableElement(content) {
  return {
    type: 'TableElement',
    content,
  };
}
function tableRowElement(content) {
  return {
    type: 'TableRowElement',
    content,
  };
}
function tableCellElement(content) {
  return {
    type: 'TableCellElement',
    content,
  };
}
function imageElement(url, option) {
  return {
    type: 'ImageElement',
    url,
    alt: option.alt,
    title: option.title,
    ...(option.role ? { role: option.role } : {}),
  };
}
function livePhotoElement(image, videoUrl) {
  return { type: 'LivePhotoElement', image, videoUrl };
}
function imageGalleryElement(content) {
  return { type: 'ImageGalleryElement', content };
}
function videoElement(url, option = {}) {
  return {
    type: 'VideoElement',
    ...(url ? { url } : {}),
    ...(option.pageUrl ? { pageUrl: option.pageUrl } : {}),
    ...(option.poster ? { poster: option.poster } : {}),
    ...(option.title ? { title: option.title } : {}),
  };
}
function mathInlineElement(latex) {
  return { type: 'MathInlineElement', latex };
}
function mathBlockElement(latex) {
  return { type: 'MathBlockElement', latex };
}

function isListItemElement(element) {
  return element.type === 'ListItemElement';
}
function isRastInlineElement(element) {
  switch (element.type) {
    case 'MathInlineElement':
    case 'ImageElement':
    case 'BreakElement':
    case 'TextElement': {
      return true;
    }
  }
  return false;
}

function inlineContent(nodes) {
  if (nodes.some((node) => !isRastInlineElement(node)))
    throw new Error('Expected inline content');
  return nodes;
}
function trimEdges(nodes) {
  var _a, _b;
  const result = nodes.map((node) =>
    node.type === 'TextElement' ? { ...node } : node
  );
  while (((_a = result[0]) == null ? void 0 : _a.type) === 'TextElement') {
    if (result[0].marks.some((mark) => mark.type === 'CodeMark')) break;
    result[0].value = result[0].value.replace(/^[\t\n\r\f ]+/, '');
    if (result[0].value) break;
    result.shift();
  }
  while (
    ((_b = result[result.length - 1]) == null ? void 0 : _b.type) ===
    'TextElement'
  ) {
    const last = result[result.length - 1];
    if (last.marks.some((mark) => mark.type === 'CodeMark')) break;
    last.value = last.value.replace(/[\t\n\r\f ]+$/, '');
    if (last.value) break;
    result.pop();
  }
  return result;
}
function headingContent(nodes) {
  return trimEdges(
    inlineContent(
      nodes.flatMap((node) =>
        node.type === 'ParagraphElement' ? node.content : [node]
      )
    )
  );
}
function flowContent(nodes) {
  const output = [];
  let pending = [];
  const flush = () => {
    output.push(...trimEdges(pending));
    pending = [];
  };
  for (const node of nodes) {
    if (isRastInlineElement(node)) pending.push(node);
    else {
      flush();
      output.push(node);
    }
  }
  flush();
  return output;
}
function blocks(nodes) {
  const output = [];
  let pending = [];
  const flush = () => {
    const content = trimEdges(pending);
    if (content.length) output.push(paragraphElement(content));
    pending = [];
  };
  for (const node of nodes) {
    if (isRastInlineElement(node)) pending.push(node);
    else {
      flush();
      if (
        node.type === 'ListItemElement' ||
        node.type === 'TableRowElement' ||
        node.type === 'TableCellElement'
      )
        output.push(...blocks(node.content));
      else output.push(node);
    }
  }
  flush();
  return output;
}
function validateNodes(nodes) {
  var _a;
  for (const node of nodes) {
    if (!node || typeof node !== 'object') throw new Error('Invalid RAST node');
    switch (node.type) {
      case 'ParagraphElement':
      case 'HeadingElement':
        if (
          node.type === 'HeadingElement' &&
          ![1, 2, 3, 4, 5, 6].includes(node.level)
        )
          throw new Error('Invalid heading');
        inlineContent(node.content);
        validateNodes(node.content);
        break;
      case 'ListElement':
        if (node.content.some((item) => item.type !== 'ListItemElement'))
          throw new Error('Invalid list');
        validateNodes(node.content);
        break;
      case 'TableElement':
        if (node.content.some((row) => row.type !== 'TableRowElement'))
          throw new Error('Invalid table');
        validateNodes(node.content);
        break;
      case 'TableRowElement':
        if (node.content.some((cell) => cell.type !== 'TableCellElement'))
          throw new Error('Invalid table row');
        validateNodes(node.content);
        break;
      case 'ListItemElement':
      case 'TableCellElement':
      case 'BlockquoteElement':
        validateNodes(node.content);
        break;
      case 'AdmonitionElement':
        if (!['info', 'tip', 'warning', 'danger'].includes(node.kind))
          throw new Error('Invalid admonition kind');
        validateNodes(node.content);
        if (node.title) {
          inlineContent(node.title);
          validateNodes(node.title);
        }
        break;
      case 'ReferenceCardElement':
        if (typeof node.url !== 'string' || !node.url)
          throw new Error('Invalid reference card');
        for (const inline of [node.title, node.description]) {
          if (!inline) continue;
          inlineContent(inline);
          validateNodes(inline);
        }
        break;
      case 'TextElement':
        if (typeof node.value !== 'string' || !Array.isArray(node.marks))
          throw new Error('Invalid text');
        break;
      case 'MathInlineElement':
      case 'MathBlockElement':
        if (typeof node.latex !== 'string' && !node.layout)
          throw new Error('Invalid formula');
        break;
      case 'CodeBlockElement':
        if (typeof node.code !== 'string') throw new Error('Invalid code');
        break;
      case 'ImageElement':
        if (typeof node.url !== 'string') throw new Error('Invalid image');
        break;
      case 'ImageGalleryElement':
        if (
          !Array.isArray(node.content) ||
          node.content.length < 2 ||
          node.content.some(
            (item) =>
              (item == null ? void 0 : item.type) !== 'ImageElement' &&
              (item == null ? void 0 : item.type) !== 'LivePhotoElement'
          )
        )
          throw new Error('A gallery needs at least two photos');
        validateNodes(node.content);
        break;
      case 'LivePhotoElement':
        if (
          ((_a = node.image) == null ? void 0 : _a.type) !== 'ImageElement' ||
          !node.image.url ||
          typeof node.videoUrl !== 'string' ||
          !node.videoUrl
        )
          throw new Error('A live photo needs a still image and a video URL');
        validateNodes([node.image]);
        break;
      case 'VideoElement':
        if (!node.url && !node.pageUrl && !node.poster)
          throw new Error('Invalid video');
        for (const value of [node.url, node.pageUrl, node.poster, node.title])
          if (value !== void 0 && typeof value !== 'string')
            throw new Error('Invalid video');
        break;
      case 'BreakElement':
        break;
      default:
        throw new Error('Unknown RAST node');
    }
  }
}

function parseHandlerKey(key) {
  const [tag, ...classes] = key.split('.');
  return { tag, classes };
}
function matchesHandlerKey(key, element) {
  const { classes } = parseHandlerKey(key);
  if (!classes.length) return true;
  const own = (element.attr('class') ?? '').split(/\s+/);
  return classes.every((name) => own.includes(name));
}
class RastParser {
  constructor(rules) {
    this.rules = rules;
  }
  rules;
  parseRichText(element) {
    return this.parse(element).document;
  }
  parse(source) {
    const element = source.clone();
    const rules = [...this.rules].sort(compareRules);
    const handlers = /* @__PURE__ */ new Map();
    for (const entry of rules)
      for (const key of Object.keys(entry.rule.handlers)) {
        const { tag } = parseHandlerKey(key);
        handlers.set(tag, [...(handlers.get(tag) ?? []), { entry, key }]);
      }
    let hits = /* @__PURE__ */ new Map();
    const diagnostics = [];
    const children = (node, marks) =>
      node.children().flatMap((child) => parse(child, marks));
    const parse = (node, marks) => {
      if (node.nodeType === HtmlNodeType.Text) {
        const raw = node.text();
        const value = marks.some((mark) => mark.type === 'CodeMark')
          ? raw
          : raw.replace(/[\t\n\r\f ]+/g, ' ');
        return value ? [textElement(value, marks)] : [];
      }
      const element2 = node;
      const tag = element2.nodeName.toLowerCase();
      for (const { entry, key } of handlers.get(tag) ?? []) {
        if (!matchesHandlerKey(key, element2)) continue;
        const previous = new Map(
          [...hits].map(([id, hit]) => [id, { ...hit }])
        );
        const diagnosticStart = diagnostics.length;
        try {
          const input = entry.kind === 'base' ? element2 : element2.clone();
          const result = entry.rule.handlers[key]({
            element: input,
            marks,
            children: (next = marks) => children(input, next),
          });
          if (result.kind === 'unmatched') {
            hits = previous;
            diagnostics.length = diagnosticStart;
            continue;
          }
          if (result.kind === 'converted') validateNodes(result.nodes);
          else if (result.kind !== 'dropped')
            throw new Error('Invalid rule result');
          const hit = hits.get(entry.id) ?? {
            id: entry.id,
            converted: 0,
            dropped: 0,
          };
          if (result.kind === 'converted') hit.converted++;
          else hit.dropped++;
          hits.set(entry.id, hit);
          return result.kind === 'converted' ? result.nodes : [];
        } catch (error) {
          hits = previous;
          diagnostics.length = diagnosticStart;
          diagnostics.push({
            ruleId: entry.id,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return children(element2, marks);
    };
    const document = richTextDocument(blocks(parse(element, [])));
    validateNodes(document.body);
    return {
      document,
      matchedRules: [...hits.values()].sort((a, b) =>
        a.id.localeCompare(b.id, 'en')
      ),
      diagnostics,
    };
  }
}

function classProbe(root) {
  let tokens;
  return (meta) => {
    if (!meta.requiredClasses) return true;
    if (!tokens) {
      const result = /* @__PURE__ */ new Set();
      const visit = (element) => {
        for (const token of (element.attr('class') ?? '').split(/[\t\n\f\r ]+/))
          if (token) result.add(token);
        for (const child of element.children())
          if (child.nodeType !== HtmlNodeType.Text) visit(child);
      };
      visit(root);
      tokens = result;
    }
    return (
      (!meta.requiredClasses.all ||
        meta.requiredClasses.all.every((token) => tokens.has(token))) &&
      (!meta.requiredClasses.any ||
        meta.requiredClasses.any.some((token) => tokens.has(token)))
    );
  };
}

function hasContent(element) {
  return (
    !!element &&
    (!!element.text().trim() ||
      ['img', 'video', 'audio', 'iframe'].includes(
        element.nodeName.toLowerCase()
      ) ||
      !!element.query('img,video,audio,iframe'))
  );
}
function validateDocument(document) {
  var _a, _b, _c, _d, _e, _f, _g;
  if (!document.article && !document.video && !document.discussion)
    throw new Error('Rule returned an empty webpage');
  if (document.article && document.video)
    throw new Error('Article and video are mutually exclusive');
  if (
    document.article &&
    (!((_a = document.article.title) == null ? void 0 : _a.trim()) ||
      !hasContent((_b = document.article.content) == null ? void 0 : _b.html))
  )
    throw new Error('Article has no title or content');
  for (const supplement of ((_c = document.article) == null
    ? void 0
    : _c.supplements) ?? []) {
    if (!hasContent((_d = supplement.content) == null ? void 0 : _d.html))
      throw new Error('Article supplement has no content');
  }
  if (
    document.video &&
    (!((_e = document.video.title) == null ? void 0 : _e.trim()) ||
      !((_f = document.video.pageUrl) == null ? void 0 : _f.trim()))
  )
    throw new Error('Video has no title or page URL');
  if (
    ((_g = document.video) == null ? void 0 : _g.description) &&
    !hasContent(document.video.description.html)
  )
    throw new Error('Video description has no content');
  const post = (value) => {
    var _a2, _b2;
    if (!hasContent((_a2 = value.content) == null ? void 0 : _a2.html))
      throw new Error('Post has no content');
    (_b2 = value.children) == null ? void 0 : _b2.forEach(post);
  };
  if (document.discussion) {
    if (
      !Array.isArray(document.discussion.posts) ||
      (!document.discussion.posts.length &&
        !document.article &&
        !document.video)
    )
      throw new Error('Discussion has no posts');
    document.discussion.posts.forEach(post);
  }
}
async function extractWebpage(element, options) {
  const diagnostics = [];
  const content = readonlyHtmlElement(element);
  const probe = classProbe(content);
  const candidates = options.rules.candidates(options.url);
  for (let index = 0; index < candidates.length; ) {
    const priority = candidates[index].meta.order ?? 0;
    const successes = [];
    while (
      index < candidates.length &&
      (candidates[index].meta.order ?? 0) === priority
    ) {
      const entry = candidates[index++];
      try {
        if (!probe(entry.meta)) continue;
        const local = [];
        const { rule } = await options.rules.swast(entry.id);
        const document = rule.parse({
          url: options.url,
          content,
          report: (diagnostic) =>
            local.push({ ruleId: entry.id, ...diagnostic }),
          utils: {
            parseTime(value, format) {
              if (!value) return void 0;
              const timestamp = options.parseTime(value.trim(), format);
              return Number.isFinite(timestamp)
                ? { timeString: value, timestamp }
                : { timeString: value };
            },
          },
        });
        diagnostics.push(...local);
        if (!document) continue;
        validateDocument(document);
        if (local.some((item) => item.incomplete)) continue;
        successes.push({ id: entry.id, document });
      } catch (error) {
        diagnostics.push({
          ruleId: entry.id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (successes.length > 1) {
      diagnostics.push({
        message: `Ambiguous SWAST rules: ${successes
          .map((item) => item.id)
          .join(', ')}`,
      });
      return { document: null, diagnostics, failed: true };
    }
    if (successes.length === 1)
      return {
        document: successes[0].document,
        ruleId: successes[0].id,
        diagnostics,
        failed: false,
      };
  }
  return { document: null, diagnostics, failed: diagnostics.length > 0 };
}

async function parseWebpage$1(element, options) {
  const extracted = await extractWebpage(element, {
    url: options.url,
    rules: options.rules,
    parseTime: options.parseTime,
  });
  const diagnostics = [...extracted.diagnostics];
  const matchedRules = {
    swast: extracted.ruleId ? [extracted.ruleId] : [],
    rast: [],
  };
  if (!extracted.document)
    return {
      status: extracted.failed ? 'failed' : 'unsupported',
      document: null,
      matchedRules,
      diagnostics,
    };
  let incomplete = extracted.failed;
  const hits = /* @__PURE__ */ new Map();
  const parser = new RastParser(await options.rules.content(extracted.ruleId));
  const content = (source, path) => {
    try {
      if (!(source == null ? void 0 : source.html))
        throw new Error('Missing content');
      const parsed = parser.parse(source.html);
      for (const hit of parsed.matchedRules) {
        const total = hits.get(hit.id) ?? {
          id: hit.id,
          converted: 0,
          dropped: 0,
        };
        total.converted += hit.converted;
        total.dropped += hit.dropped;
        hits.set(hit.id, total);
      }
      diagnostics.push(
        ...parsed.diagnostics.map((item) => ({ ...item, path }))
      );
      return parsed.document;
    } catch (error) {
      incomplete = true;
      diagnostics.push({
        path,
        message: error instanceof Error ? error.message : String(error),
        incomplete: true,
      });
      return { type: 'RichTextDocument', body: [] };
    }
  };
  const post = (source, path) => ({
    ...source,
    children: void 0,
    content: content(source.content, `${path}.content`),
    ...(source.children
      ? {
          children: source.children.map((child, index) =>
            post(child, `${path}.children.${index}`)
          ),
        }
      : {}),
  });
  const document = {};
  if (extracted.document.article) {
    const { supplements, ...article } = extracted.document.article;
    document.article = {
      ...article,
      content: content(extracted.document.article.content, 'article.content'),
      ...(supplements
        ? {
            supplements: supplements.map((supplement, index) => ({
              ...supplement,
              content: content(
                supplement.content,
                `article.supplements.${index}.content`
              ),
            })),
          }
        : {}),
    };
    if (!document.article.content.body.length) incomplete = true;
  }
  if (extracted.document.video) {
    const { description, ...video } = extracted.document.video;
    document.video = {
      ...video,
      ...(description
        ? { description: content(description, 'video.description') }
        : {}),
    };
  }
  if (extracted.document.discussion) {
    document.discussion = {
      ...extracted.document.discussion,
      posts: extracted.document.discussion.posts.map((source, index) =>
        post(source, `discussion.posts.${index}`)
      ),
    };
  }
  matchedRules.rast = [...hits.values()].sort((a, b) =>
    a.id.localeCompare(b.id, 'en')
  );
  return {
    status: incomplete ? 'failed' : 'ready',
    document,
    matchedRules,
    diagnostics,
  };
}

class IndexedRules {
  constructor(catalog, importRule, hostKey = (host) => host) {
    this.catalog = catalog;
    this.importRule = importRule;
    this.hostKey = hostKey;
    for (const entry of catalog.filter((rule) => rule.kind === 'swast')) {
      for (const host of new Set(entry.meta.hosts.map(normalizeHost))) {
        this.byHost.set(host, [...(this.byHost.get(host) ?? []), entry]);
      }
    }
  }
  catalog;
  importRule;
  hostKey;
  byHost = /* @__PURE__ */ new Map();
  pending = /* @__PURE__ */ new Map();
  candidates(url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return [];
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) return [];
    return (
      this.byHost.get(this.hostKey(normalizeHost(parsed.hostname))) ?? []
    ).filter(
      (entry) =>
        !entry.meta.pathPrefixes ||
        entry.meta.pathPrefixes.some((prefix) =>
          parsed.pathname.startsWith(prefix)
        )
    );
  }
  hasSwast(id) {
    return this.catalog.some(
      (entry) => entry.kind === 'swast' && entry.id === id
    );
  }
  load(entry) {
    let task = this.pending.get(entry.id);
    if (!task) {
      task = this.importRule(entry).then(({ rule }) => {
        if (
          !rule ||
          (entry.kind === 'swast'
            ? typeof rule.parse !== 'function'
            : !rule.handlers)
        )
          throw new Error(`Invalid rule export: ${entry.id}`);
        return rule;
      });
      this.pending.set(entry.id, task);
      task.catch(() => {
        if (this.pending.get(entry.id) === task) this.pending.delete(entry.id);
      });
    }
    return task;
  }
  async swast(id) {
    const entry = this.catalog.find(
      (candidate) => candidate.kind === 'swast' && candidate.id === id
    );
    if (!entry) throw new Error(`Unknown SWAST rule: ${id}`);
    return { ...entry, rule: await this.load(entry) };
  }
  async content(swastRule) {
    if (swastRule && !this.hasSwast(swastRule))
      throw new Error(`Unknown SWAST context: ${swastRule}`);
    const entries = this.catalog.filter(
      (entry) =>
        entry.kind !== 'swast' &&
        (!entry.meta.swastRules ||
          (swastRule && entry.meta.swastRules.includes(swastRule)))
    );
    return Promise.all(
      entries.map(async (entry) => ({
        ...entry,
        rule: await this.load(entry),
      }))
    );
  }
}

const _siteText3 = String.fromCodePoint(121, 117, 113, 117, 101);
const _siteText2 = String.fromCodePoint(108, 101, 97, 114, 110, 101, 115, 116);
const _siteText = String.fromCodePoint(110, 111, 116, 105, 111, 110);
function entry(id, kind, meta, load) {
  return {
    id,
    kind,
    meta: {
      name: id,
      ...meta,
    },
    load,
  };
}
const rules = new IndexedRules(
  [
    entry(
      '558b5e4b8965e603d57b5d4e',
      'templates',
      {
        order: 0,
        swastRules: ['3702e97099de643a5055b862'],
      },
      () => import('./6ac8986cc69f2eb8.mjs')
    ),
    entry(
      '4bcc0c8e224f31f2155af0e7',
      'templates',
      {
        order: 1,
        swastRules: ['207b55933fafd1fe8bbc1438'],
      },
      () => import('./44431dde2b878b1f.mjs')
    ),
    entry(
      '4e5a658304ecbb4dd8d60563',
      'templates',
      {
        order: 2,
        swastRules: ['d14c1690184cea3710ed1691'],
      },
      () => import('./ce41ffec30f44968.mjs')
    ),
    entry(
      'e4a45559637f6139c11455f4',
      'templates',
      {
        order: 3,
        swastRules: ['ab52ae89bcc0c156cedc608e'],
      },
      () => import('./f04f40f926a4bec5.mjs')
    ),
    entry(
      'eae721e26163598727a66ada',
      'templates',
      {
        order: 4,
        swastRules: ['5f7a82129d3b92d197234d1d', 'a53b22e3eb3638702998e13c'],
      },
      () => import('./07e43f0bfba91f2d.mjs')
    ),
    entry(
      'd3a69ab89da76d818cf19275',
      'templates',
      {
        order: 5,
        swastRules: ['ffcddb34078deb5437447205'],
      },
      () => import('./d8e6a583dcfa9e24.mjs')
    ),
    entry(
      '65f5cf89d4ab0bdcb94494ab',
      'templates',
      {
        order: 6,
        swastRules: ['2a9aaa49cfa3046e4979d7b0'],
      },
      () => import('./a887571bd871aa21.mjs')
    ),
    entry(
      '241b5a5c0ce7f7bdefdf728e',
      'templates',
      {
        order: 7,
        swastRules: ['e145def6e01fb87e8dd22091'],
      },
      () => import('./f2d7c5cce79b1321.mjs')
    ),
    entry(
      'f333ab93e81a94351925af93',
      'templates',
      {
        order: 8,
        swastRules: ['08c0ec6636d2aa40245444fc'],
      },
      () => import('./ae5c9953509f43bf.mjs')
    ),
    entry(
      '2b91e6cc2bc3fea12964e357',
      'templates',
      {
        order: 9,
        swastRules: ['6855542fb90bd825b5e65cf8'],
      },
      () => import('./5dc0723d6897976f.mjs')
    ),
    entry(
      'ffd08039881b66cb5b11b1eb',
      'templates',
      {
        order: 10,
        swastRules: ['e6e746d1362d72c7f8eefa26'],
      },
      () => import('./d773caf0312b983a.mjs')
    ),
    entry(
      '9242a5c9c214717680e79d20',
      'templates',
      {
        order: 11,
        swastRules: ['919076e28d4384a43c9b9f74', '1603e52768845329a3673187'],
      },
      () => import('./905c0e3295574fda.mjs')
    ),
    entry(
      'e3d532b885838ad93b75f28a',
      'templates',
      {
        order: 12,
        swastRules: ['3450d8c52b7d571c2aa15741'],
      },
      () => import('./222fa1e25c69d676.mjs')
    ),
    entry(
      '65b7301e3a4adf4efd0023da',
      'templates',
      {
        order: 13,
        swastRules: ['0aa33aec7049e0972e704701'],
      },
      () => import('./2ce3800be4378425.mjs')
    ),
    entry(
      '3e14f41aef016248ccc4e952',
      'templates',
      {
        order: 14,
        swastRules: ['082a46668e9b8bf9c1a843b7'],
      },
      () => import('./1f394f91015bd1fb.mjs')
    ),
    entry(
      '59a120abe8e642fde00d05b5',
      'templates',
      {
        order: 15,
        swastRules: ['bcfe45277af9a1f86a11c596'],
      },
      () => import('./358aa9b9e8ad802f.mjs')
    ),
    entry(
      '4f6d2c61cb73672b167ec6b7',
      'templates',
      {
        order: 16,
        swastRules: ['5136a37ebe15eea96fdf040d'],
      },
      () => import('./539420a2ffc20672.mjs')
    ),
    entry(
      'b06f36c3bf7fecb363f312f8',
      'templates',
      {
        order: 17,
        swastRules: ['1f041b55234c2d318fdbf7d1'],
      },
      () => import('./97330dd0ba06d9cd.mjs')
    ),
    entry(
      '0a0d5ebe921a4ccec74eac4e',
      'templates',
      {
        order: 18,
        swastRules: ['69376533f64c725e8df3bc2f'],
      },
      () => import('./5f2deaf29c3a3976.mjs')
    ),
    entry(
      'e2700aed65a5b2489bbfad23',
      'swast',
      {
        hosts: [
          '4850b6333d7f206e297b43548c6df1372ec39b7a8757c5f14308101af4712b28',
        ],
        pathPrefixes: ['/podcast/'],
        requiredClasses: {
          all: ['episode__title', 'episode__content'],
        },
      },
      () => import('./1339c5879a3fc975.mjs')
    ),
    entry(
      '3702e97099de643a5055b862',
      'swast',
      {
        hosts: [
          '0754c4884929a436523d9261b6d33f0656256322c877d4fefe8761762d65ab29',
        ],
        pathPrefixes: ['/forum/viewthread.php'],
        requiredClasses: {
          all: ['postauthor', 'postcontent', 'defaultpost'],
        },
      },
      () => import('./1e404094447b7144.mjs')
    ),
    entry(
      '82a56fdd26a97a836f29ae2c',
      'swast',
      {
        hosts: [
          '54854e63668705f0a2281bc644081e2c4c655d500cf224753e0b2a46cd9a08e5',
        ],
        pathPrefixes: ['/index.php/'],
      },
      () => import('./3bdce2a2b0ae83f9.mjs')
    ),
    entry(
      'a5c91eff2acae1a11c1845f0',
      'swast',
      {
        hosts: [
          'c2b04613d932a176bfc3a0686b03d13aa45d7c42f1511a62536b4a10e0557c19',
        ],
        pathPrefixes: ['/index.php/'],
        requiredClasses: {
          all: ['post-title', 'post-content'],
        },
      },
      () => import('./25e19b43f60716b3.mjs')
    ),
    entry(
      'a6c4190e400b44f6a0882be0',
      'swast',
      {
        hosts: [
          '2bba82c4806a927444b7c3e6b5d9846dbef3927e2b582ebcd88faefb7256226f',
        ],
        requiredClasses: {
          all: ['entry-content', 'gb-headline'],
        },
      },
      () => import('./3ce7a9c9e8f63c2b.mjs')
    ),
    entry(
      '207b55933fafd1fe8bbc1438',
      'swast',
      {
        hosts: [
          '7bc5dcb0b801b800db3745e1bf5172e11e35f1305e3d87deeec3c2e7712520eb',
        ],
        pathPrefixes: ['/blog/'],
      },
      () => import('./6c32d1f978d538df.mjs')
    ),
    entry(
      '33ef26d459ab1b7e7d794786',
      'swast',
      {
        hosts: [
          'd318762d9a7b1ecbb23619b165e3fabed4a908c753c140dcbc029d9d12dc8917',
        ],
        pathPrefixes: ['/engineering/'],
      },
      () => import('./0999dcdb143935aa.mjs')
    ),
    entry(
      '69afc470f94fa2d8273cca5b',
      'swast',
      {
        hosts: [
          '040e49eeca924515e9d87b8fb8e85f1cb0095245ce075a35ecaf8b71f4b64840',
        ],
        pathPrefixes: ['/forums/thread/'],
      },
      () => import('./a325472a49396acc.mjs')
    ),
    entry(
      '2bc6795f4f580551d83958eb',
      'swast',
      {
        hosts: [
          'b30be8b75204591fffbb79af9fea36706e349b06d272f188984cb48831c9b873',
        ],
        pathPrefixes: ['/thread.jspa'],
      },
      () => import('./d3176f0953357679.mjs')
    ),
    entry(
      'd14c1690184cea3710ed1691',
      'swast',
      {
        hosts: [
          '21d180a10dbb6fdc3fc8b99522daacc3a0478c675e0cfe32423485365d6c3be1',
        ],
      },
      () => import('./9edd7207a8289228.mjs')
    ),
    entry(
      'ab52ae89bcc0c156cedc608e',
      'swast',
      {
        hosts: [
          'c5fd700c575cfc15c068b1fb882472fd82de39630dabf67d85a41bf58d5f0a36',
        ],
        pathPrefixes: ['/learn/', '/blog/'],
        requiredClasses: {
          all: ['hero-main-title', 'text-content'],
        },
      },
      () => import('./c61c16038380f5ac.mjs')
    ),
    entry(
      '5f7a82129d3b92d197234d1d',
      'swast',
      {
        hosts: [
          '4727900dd5ec4a1d66e4104dde3ebbf03c37529ebc65111e6abbe3c2afac6c22',
        ],
        pathPrefixes: ['/video/'],
        requiredClasses: {
          all: ['video-title', 'up-info-container'],
        },
      },
      () => import('./7a39407c798d2e58.mjs')
    ),
    entry(
      'a53b22e3eb3638702998e13c',
      'swast',
      {
        hosts: [
          '4727900dd5ec4a1d66e4104dde3ebbf03c37529ebc65111e6abbe3c2afac6c22',
        ],
        pathPrefixes: ['/opus/'],
        requiredClasses: {
          all: ['opus-module-content', 'opus-module-title__content'],
        },
      },
      () => import('./3fdbbe03abe79c03.mjs')
    ),
    entry(
      'ffcddb34078deb5437447205',
      'swast',
      {
        hosts: [
          'c192d246e18f6d7042d917509cba1de93ecd107fd57451f1c10eeded1a06230f',
        ],
        pathPrefixes: ['/graphics/'],
        requiredClasses: {
          all: ['code-section', 'bylinePaul'],
        },
      },
      () => import('./f156daca07b00cfd.mjs')
    ),
    entry(
      'ea4e830b6fef34eeaaf91d79',
      'swast',
      {
        hosts: [
          '2172d897c975b421ff50375df5fb6c81966aa49ced03125fedd2ba45b9904b04',
        ],
        pathPrefixes: ['/post/'],
      },
      () => import('./162e48baa37ca7c6.mjs')
    ),
    entry(
      '6ef0fb5fe562a5fc9a9f4565',
      'swast',
      {
        hosts: [
          '303104dd9decb111bd09b8c06b1d3e733dbb3e49dc82b02299490bcb0f562273',
        ],
        pathPrefixes: ['/algorithms/'],
      },
      () => import('./b9ebfc368edba162.mjs')
    ),
    entry(
      'b4e3915512f94ca383160b97',
      'swast',
      {
        hosts: [
          'd56ac2a9ea4a4a2c4e234d231a4ff254cde025dd6003ed17a3a2c3bf82343aab',
          'f8e5b9cf9e658da7c0f6d858d41b38975f4a53cf03abbcb18b79cbf6318dc87d',
        ],
        requiredClasses: {
          all: ['email-detail__header', 'subject', 'email-detail__body'],
        },
      },
      () => import('./34c91a41f8805efe.mjs')
    ),
    entry(
      '2a9aaa49cfa3046e4979d7b0',
      'swast',
      {
        hosts: [
          '84295a28afe6afc24f15603b7866665717d44cb02903b42efd79490af286db4c',
        ],
        pathPrefixes: ['/blog/'],
        requiredClasses: {
          all: ['prose'],
        },
      },
      () => import('./6dbe2e73c32405e4.mjs')
    ),
    entry(
      '3966fefe00c334c73e16facd',
      'swast',
      {
        hosts: [
          '6b19b8ef36424e904945a36a734f1a1ac80c06fe5779417d40be7ad24f9848b0',
        ],
        requiredClasses: {
          all: ['post-title', 'post-body'],
        },
      },
      () => import('./c8fae06902602c50.mjs')
    ),
    entry(
      '38668bf4f520330b25823886',
      'swast',
      {
        hosts: [
          '38d310e6a177af253e506864753f28caaf7ff013b17990c2c1e1b83ae13f3279',
        ],
        pathPrefixes: ['/forum.php'],
      },
      () => import('./954e6303b3281edb.mjs')
    ),
    entry(
      '2ccc86ae52d9646a333ca992',
      'swast',
      {
        hosts: [
          'f2ee27995bfff7668abfed3268b2abbcb9fa867f9ed3fb8f03f338300b04e16c',
        ],
        pathPrefixes: ['/blog/'],
      },
      () => import('./4c61d5e232bde000.mjs')
    ),
    entry(
      'dc434ba1122f22a4eccacded',
      'swast',
      {
        hosts: [
          'b1fc24af6bf983c73fcaec62b17564a91abb087098e6257b2a4708d4089f5afa',
        ],
      },
      () => import('./4c5a055eaac8276c.mjs')
    ),
    entry(
      'e483ab5b1387214329b75222',
      'swast',
      {
        hosts: [
          'aeb2e02210f44cd7f45cbe35b9543016eb91dc31723aa23312faf3efcd15ceed',
        ],
      },
      () => import('./a66c9a922924c972.mjs')
    ),
    entry(
      'e145def6e01fb87e8dd22091',
      'swast',
      {
        hosts: [
          '0942621a7cfa96c1476115bb6a3702b4424478e19c03b389e70a33fe280acc7b',
        ],
        pathPrefixes: ['/bbs4/index.php'],
        requiredClasses: {
          all: ['main-title', 'post-content', 'content-section'],
        },
      },
      () => import('./08758d052e5ee43f.mjs')
    ),
    entry(
      'e0430399e25a44e9e11dad39',
      'swast',
      {
        hosts: [
          '02c96d7bf6b2e7fef9881f96ec8d2dce084ce95ae3f368260078b0e570f0d961',
        ],
        pathPrefixes: ['/docs/'],
      },
      () => import('./36711da52d61a53e.mjs')
    ),
    entry(
      '08c0ec6636d2aa40245444fc',
      'swast',
      {
        hosts: [
          'a88ab60df8bd80e2bb9d44e70c4aa980442dc6d3171787a62d72f91d7314284d',
        ],
      },
      () => import('./f3c8f8174561510b.mjs')
    ),
    entry(
      '1c19da914a95821951152dfb',
      'swast',
      {
        hosts: [
          '7c8a84ca08d3168b37f20607115f942c32e48e686ab9f2e51e90c99ec4a43f08',
        ],
      },
      () => import('./2d54fa6d3681402b.mjs')
    ),
    entry(
      'cc909bca5607defb6fc14604',
      'swast',
      {
        hosts: [
          '0ad3bbce604dabc515e82b467730ca469deac621cf923357046be25e8a14d16d',
        ],
        pathPrefixes: ['/yjs-docs-zh-cn/routes/'],
      },
      () => import('./5e22452a09d15de2.mjs')
    ),
    entry(
      'd908f6b4db34c416b3185173',
      'swast',
      {
        hosts: [
          'abaa9ea8fd2c0a8c630d3903e4f7c21ff4b8a6357af5ced7052324bce8adbae6',
        ],
        requiredClasses: {
          all: ['markdown-content'],
        },
      },
      () => import('./aea07804842a0636.mjs')
    ),
    entry(
      'dd6c1fdca0c71127d6857ca6',
      'swast',
      {
        hosts: [
          '86c4187e4a2aeb8da70c2360dbf38b2542ba19ef0ec2db5aaff61431f7d00efd',
        ],
        requiredClasses: {
          all: ['custom-' + _siteText, _siteText],
        },
      },
      () => import('./cc163f73a116f8fa.mjs')
    ),
    entry(
      '6855542fb90bd825b5e65cf8',
      'swast',
      {
        hosts: [
          'd9c276833c1b106e68d7f2f183d15d44a1ffaa31a8db2e59830f8b9571f36886',
        ],
        pathPrefixes: ['/articles/'],
      },
      () => import('./f2d223263d6e0957.mjs')
    ),
    entry(
      'd21b40b7fc9a553eb205ebd4',
      'swast',
      {
        hosts: [
          '3aeb002460381c6f258e8395d3026f571f0d9a76488dcd837639b13aed316560',
        ],
      },
      () => import('./926268e2114e5fa8.mjs')
    ),
    entry(
      '2db782624938ac7009423ab8',
      'swast',
      {
        hosts: [
          '3aeb002460381c6f258e8395d3026f571f0d9a76488dcd837639b13aed316560',
        ],
        requiredClasses: {
          all: ['markdown-body', 'repository-content'],
        },
      },
      () => import('./2583903b06a6f83a.mjs')
    ),
    entry(
      'c4a52c11df77e5a6526992d9',
      'swast',
      {
        hosts: [
          '34abd3a76ce8f2333b6e439804a4ffddeb55227758df1245e1cc66928295c660',
        ],
        pathPrefixes: ['/users/', '/admin/'],
        requiredClasses: {
          all: ['hgroup', 'region'],
        },
      },
      () => import('./e170ebdc1f15cf21.mjs')
    ),
    entry(
      '12129970b4293e3055041360',
      'swast',
      {
        hosts: [
          '45167720607878b726ad302e1e8fc5e5624f9b7d128ed2d9e7c72985d284bd3a',
        ],
      },
      () => import('./a230c65c317e85a4.mjs')
    ),
    entry(
      'e6e746d1362d72c7f8eefa26',
      'swast',
      {
        hosts: [
          '7caff9e64d565c9c8cbb57969ecd58bf1b9bd528537b410dc45ae8f0736ff767',
        ],
        pathPrefixes: ['/item'],
        requiredClasses: {
          all: ['fatitem', 'athing'],
          any: ['titleline', 'titlelink'],
        },
      },
      () => import('./f9975276b2517fcb.mjs')
    ),
    entry(
      'fa326cf2682635cab0f47689',
      'swast',
      {
        hosts: [
          'efb5cd50dffe04435faef318eacc7a4c74dfd40276eaabe4d2fae2a4730761a7',
        ],
      },
      () => import('./2db25d83431a2fc2.mjs')
    ),
    entry(
      'f096f1bcf4ddf7a126bb06f1',
      'swast',
      {
        hosts: [
          '30e275412f95348dd026a0c60267c1ba593cf120d6a0bce500b7ea594d2d2602',
        ],
        pathPrefixes: ['/posts/'],
      },
      () => import('./a52c4efd529b61a5.mjs')
    ),
    entry(
      '0b789466a871cd18c40a901b',
      'swast',
      {
        hosts: [
          'c93cf0caa66d63c571679c7242214dc6012341a72f6aab00e05dc9ca15d8e9be',
          'c93cf0caa66d63c571679c7242214dc6012341a72f6aab00e05dc9ca15d8e9be',
        ],
        pathPrefixes: ['/post/'],
      },
      () => import('./d54067e42ae5d530.mjs')
    ),
    entry(
      '91ebeec5f787ac38d71c9dd2',
      'swast',
      {
        hosts: [
          '82a3e4732e8a537bd525de81490de375549cb4fe87774c5e52bfa6f285f2190d',
        ],
        pathPrefixes: ['/article/'],
      },
      () => import('./34aa4c1ba5e87240.mjs')
    ),
    entry(
      '07771fb75cddf2e38a185341',
      'swast',
      {
        hosts: [
          'a16326411bfb7b6c1e3b387ea487782fd987a1e0be06b62764f6f15bd3172e92',
        ],
        requiredClasses: {
          all: ['post'],
        },
      },
      () => import('./a76b84bfa58e9eb5.mjs')
    ),
    entry(
      '3450d8c52b7d571c2aa15741',
      'swast',
      {
        hosts: [
          'ac0500ec79b2284a686fbfbf541224ad1a6d60956ac3d3eece568077bfd02bb8',
        ],
        pathPrefixes: ['/article/'],
        requiredClasses: {
          all: ['post-header__title', 'post-content'],
        },
      },
      () => import('./0304794c606a2d12.mjs')
    ),
    entry(
      '8176f59b0a7454c7af57f365',
      'swast',
      {
        hosts: [
          '9eb7391b0420242c5ec2ce6a0a04465ae4bee420e931cc494deb2ee729454399',
        ],
        pathPrefixes: ['/blog/'],
        requiredClasses: {
          all: ['blog-item-content', 'entry-title'],
        },
      },
      () => import('./07288f3c63ad0184.mjs')
    ),
    entry(
      '0aa33aec7049e0972e704701',
      'swast',
      {
        hosts: [
          '3a3d6a465e2558d043a0ffa43708a9f247bd724ad47403de0439e4a7d359cfed',
        ],
      },
      () => import('./b0a9a73c6cb8384f.mjs')
    ),
    entry(
      '84a25ba87139214bf708d9e2',
      'swast',
      {
        hosts: [
          '169f3f78bb1d65d16cd0fc81fd65e581077c8daa563f463ea1fcee45c763b20c',
        ],
        pathPrefixes: ['/p/'],
      },
      () => import('./cb5cf57beac55b81.mjs')
    ),
    entry(
      '919076e28d4384a43c9b9f74',
      'swast',
      {
        hosts: [
          'a512d45ba5685f13745aa4659df7c3ea42e85de4e8314e56596cfa06631ba6a1',
        ],
        requiredClasses: {
          all: ['post-body', 'post-title'],
        },
      },
      () => import('./39160bb2ee577ed2.mjs')
    ),
    entry(
      '431bc8d4ce761cb22532e0e7',
      'swast',
      {
        hosts: [
          '7858d4ba691d5b5b244d461725ccc739ac11cb98711cc69472ddd90c7c4007a7',
        ],
        pathPrefixes: ['/post/'],
        requiredClasses: {
          all: ['article-title', 'article-content'],
        },
      },
      () => import('./17c411630eba5732.mjs')
    ),
    entry(
      'f96e65763ec0a486650950af',
      'swast',
      {
        hosts: [
          '44bda1737fadd0531f330a32c436edc4c45c256b78e0e43912c2631dfb52444b',
        ],
        requiredClasses: {
          all: ['blog-post-title', 'blog-post-content'],
        },
      },
      () => import('./d8e2eb89360c91ee.mjs')
    ),
    entry(
      '082a46668e9b8bf9c1a843b7',
      'swast',
      {
        hosts: [
          '8e1b91142128429fbac9773c05e19db369bea8d31748af94bf70f27077847c9c',
        ],
        requiredClasses: {
          all: ['entry-header', 'entry-content'],
        },
      },
      () => import('./be6f09d16b176552.mjs')
    ),
    entry(
      '05f0618af6dae9334e89dc10',
      'swast',
      {
        hosts: [
          '86d1ecb6835cffa200cb7807b5449c96cb14ffe7c9b8f840b75de333887ae8a0',
        ],
        pathPrefixes: ['/~' + _siteText2 + '/les/'],
      },
      () => import('./4a6bbfaf72a6022c.mjs')
    ),
    entry(
      'a86e3ff4614dfe4d61e42817',
      'swast',
      {
        hosts: [
          '73ed9f185664ac67a6287337f5762ba03a1707dcb1d6f206ed92e50f5d8e064b',
        ],
        pathPrefixes: ['/mozilla-archive-format/'],
      },
      () => import('./44099179d9c14b45.mjs')
    ),
    entry(
      '9e7918f79595ebc0982e0703',
      'swast',
      {
        hosts: [
          'e532e2c1eb61593b56d4483a6ec04d673e1a30a77aa08c70227ae9208362bfdb',
        ],
        requiredClasses: {
          all: ['paperBody'],
        },
      },
      () => import('./b1bc3a4c79cd94e6.mjs')
    ),
    entry(
      '9d67fe4aa2e7cbbcec89fc45',
      'swast',
      {
        hosts: [
          '240adba54d7092c7b78d38d7a09a0b52240ab26769af51c15b34e4d63c5ef56e',
          '9a12cb7db2558fa757e71cfd4a3a3640475b2b226485ed093e8d545b98b19708',
        ],
      },
      () => import('./e5020c54c9c738d4.mjs')
    ),
    entry(
      'ab30664551a54bddb1ec8984',
      'swast',
      {
        hosts: [
          'e857a3be79f7ca87fd1b98cb071eb2c9af56fb0092f734e80ddab7f170bec746',
          'e00aaedfd494f7d6b7e8a15f3dfb206037c642a900bce3af97c929564c8c02cc',
        ],
        requiredClasses: {
          all: ['entry-title', 'entry-content'],
        },
      },
      () => import('./3568236302477664.mjs')
    ),
    entry(
      'c43291f41078f3a6f05dd7e0',
      'swast',
      {
        hosts: [
          '6da3e1ba7266066267372d1bda31cebfde417a93b4755c26900cccc69b6da462',
        ],
        requiredClasses: {
          all: ['title-group', 'p-name'],
        },
      },
      () => import('./acb4a84e3b5149c8.mjs')
    ),
    entry(
      'bcfe45277af9a1f86a11c596',
      'swast',
      {
        hosts: [
          '67ca996b7054a69aa8e4fc3ad6605fe3ef0ace18edb38fc5cb375edce637761c',
        ],
        pathPrefixes: ['/forums/showthread.php'],
      },
      () => import('./c3056c416c622103.mjs')
    ),
    entry(
      'b17b11e9960063ef8942993d',
      'swast',
      {
        hosts: [
          '880f7ff4c261385fe194e02150c01c3b2d84921a2203366ed2098e27f69686b0',
        ],
        pathPrefixes: ['/blog/'],
      },
      () => import('./6deb07007735e4b1.mjs')
    ),
    entry(
      '191eb0a8ec0e64e2ffb11c88',
      'swast',
      {
        hosts: [
          '1a3ff0518c4a03a698cc239b210b91580e05474bd1650ced8b7ecd291c01a909',
        ],
        pathPrefixes: ['/originalPosts/'],
        requiredClasses: {
          all: ['post-page', 'post-wrap'],
        },
      },
      () => import('./1ef5c93e32a373fe.mjs')
    ),
    entry(
      '5df94c1fbafa4bccd71cf5a5',
      'swast',
      {
        hosts: [
          '06666dacb9b5dc534e30e9f3f4b88d2ec3a7e423bb7856cacbe18c4a16d541c8',
        ],
        requiredClasses: {
          all: ['post-title', 'post-body'],
        },
      },
      () => import('./f5d2050c0314a7c9.mjs')
    ),
    entry(
      'eb79feff57837b14eda7f2f7',
      'swast',
      {
        hosts: [
          'be0cb007cb42c3b5cbd880ab98f227aec237c4e49acb5191d6a1e198a6146f23',
        ],
      },
      () => import('./fc8a1966ddf469b9.mjs')
    ),
    entry(
      '033501453c35459ca385e3cc',
      'swast',
      {
        hosts: [
          'ab542ce929c76b74f4bc7f1847a6a8b87fa237672666d13a5d0949a003a6a627',
        ],
        requiredClasses: {
          all: ['art-hd', 'content'],
        },
      },
      () => import('./fcacfdaca7b384ef.mjs')
    ),
    entry(
      '4284b896e881cfc437377910',
      'swast',
      {
        hosts: [
          '114d1e6b7631b078f25708abc797e9e04604865f6a5eb17ba09d142d57147628',
        ],
        requiredClasses: {
          all: ['subtitle'],
        },
      },
      () => import('./f63aa14c18ac0172.mjs')
    ),
    entry(
      '17d91569748249954ee2f9ac',
      'swast',
      {
        hosts: [
          '6e9cd7756e70107c91c09c909a9da17349223d4e2ec20cbf1aa250c69b3cebe7',
        ],
        pathPrefixes: ['/t/'],
      },
      () => import('./c974f37810e6b06f.mjs')
    ),
    entry(
      '9547380fbe00e88672c110bb',
      'swast',
      {
        hosts: [
          '1581d19a62b3af5ace187d01eff90c0d2da8d2f350c77b2bdc63e891d74c0877',
        ],
        pathPrefixes: ['/blog/'],
        requiredClasses: {
          all: ['markdown'],
        },
      },
      () => import('./0bdf9a2f983c55f8.mjs')
    ),
    entry(
      '2984a54525c51a5645a94841',
      'swast',
      {
        hosts: [
          '90ce957778d13b453b7416c943e1720b3379d7c77814c6b70028cbbf7aecb644',
        ],
      },
      () => import('./9ba9506a494c6be0.mjs')
    ),
    entry(
      'cdc17a0cc7ddbd360268e00b',
      'swast',
      {
        hosts: [
          '867cbb07dfa80b601d3155f99bec5ba8ef273750491ed18721d8574cb8dd954a',
        ],
        pathPrefixes: ['/blog/'],
      },
      () => import('./28a7b32c99745a8b.mjs')
    ),
    entry(
      '1bdbd3105a8f6a7edd22b64b',
      'swast',
      {
        hosts: [
          'a4f286c2efa067284284405f6a947ae359c1252b856a8225bff4ef7c7e428295',
        ],
      },
      () => import('./8d30ca0d5f141659.mjs')
    ),
    entry(
      '3b0826a52c2d755198f30e65',
      'swast',
      {
        hosts: [
          '5f34bebc1687165154fec802ebf3f9c4c5d69d6c91f3a888643a52585eb71867',
        ],
        pathPrefixes: ['/q/'],
      },
      () => import('./27bfdb3d18f13da8.mjs')
    ),
    entry(
      '157538638f48ac23c0362bd1',
      'swast',
      {
        hosts: [
          'a859b0e0aa97a7745d19f0849cada4ef5cf72c61e7882e009ae5763281d7ad0c',
        ],
        pathPrefixes: ['/p/'],
        requiredClasses: {
          all: ['item-name'],
        },
      },
      () => import('./f560d763c93c5da0.mjs')
    ),
    entry(
      '68d7356fdc53718a47a3ba6e',
      'swast',
      {
        hosts: [
          'daca81a522400979e06b569a3a45af0452d76b981498af9dc281cbc004367572',
        ],
        pathPrefixes: ['/forum/'],
      },
      () => import('./0061e631eb4dafb6.mjs')
    ),
    entry(
      '3c54ba9854b6f96c17651602',
      'swast',
      {
        hosts: [
          'c41aaf739d7d04382cd8978d8b6247d664e51ae51ee024a9a3d76193f9f8d1f0',
        ],
        pathPrefixes: ['/blog/'],
        requiredClasses: {
          all: ['relative'],
        },
      },
      () => import('./25a946936e0a0804.mjs')
    ),
    entry(
      'a0b8f07d03c70ae0b8638d23',
      'swast',
      {
        hosts: [
          'faa2e267ca97aed03c333267522f5318e269df1f1ee1ad6ee849bbc6b1851970',
          'faa2e267ca97aed03c333267522f5318e269df1f1ee1ad6ee849bbc6b1851970',
        ],
        pathPrefixes: ['/post/'],
      },
      () => import('./a7a6c798932d10dc.mjs')
    ),
    entry(
      'c09f7d54a8278aa275d1f76a',
      'swast',
      {
        hosts: [
          '96589e5f7a71b926dc76df85c95ae55a3deecca8f27dbbb6fec537dc733216b5',
        ],
        pathPrefixes: ['/questions/'],
        requiredClasses: {
          all: ['question'],
          any: ['js-post-body', 'post-text'],
        },
      },
      () => import('./b53f957e94235869.mjs')
    ),
    entry(
      '1e39dfcb385ad22e7375e6da',
      'swast',
      {
        hosts: [
          'ec865f3eec18d3632f881ad35d4dc49e2263280fb5b81c20cd984b7877c2f99d',
        ],
      },
      () => import('./6c47aa61060f547b.mjs')
    ),
    entry(
      '531bf2ff4c144494fdfe53c1',
      'swast',
      {
        hosts: [
          'ac8ff509fd95226357aaaba48cd154988ef356fd9d4b1dfcacce3c443e946c63',
        ],
        pathPrefixes: ['/posts/'],
      },
      () => import('./d15eb64260224930.mjs')
    ),
    entry(
      'df4536324485b294cfb99c73',
      'swast',
      {
        hosts: [
          '7a1fb31f141b714167d34727532674176808f11125c4b6fd6be7a83c6f0bdf31',
        ],
        requiredClasses: {
          all: ['post-title', 'post-body'],
        },
      },
      () => import('./8237b81b4629f2ee.mjs')
    ),
    entry(
      '5136a37ebe15eea96fdf040d',
      'swast',
      {
        hosts: [
          '3c8b2bbd5af1180dab341c61a990008400c0f4734771d1618913d1a8fa55c929',
          'c301b2675216f4edd00a373f724c129fecf735336c61a359332c178b78df289e',
          '7f7ed12dfe7af503db4f7d8cfa1a264a4f9610fd6677b8ae297eb9dfafab279d',
        ],
      },
      () => import('./c2f4c910433b071b.mjs')
    ),
    entry(
      '32d2328b37b371b6bfc09cbd',
      'swast',
      {
        hosts: [
          'd49765d95d24745927c1f97b7113a3c234cc4794b47635a73ec76b0239c211b0',
        ],
      },
      () => import('./ddfc07ceb47e0f99.mjs')
    ),
    entry(
      'bce363ca01ee9d0063d449cb',
      'swast',
      {
        hosts: [
          'bf9a841259591af424b4a36cdf03bc5c50684cdfdea98def6217f4046896d2fa',
        ],
        pathPrefixes: ['/go-'],
      },
      () => import('./0759f928c69cf195.mjs')
    ),
    entry(
      '1f2798effe23b33b88a4f566',
      'swast',
      {
        hosts: [
          '45fc46ee049cb1d5efda76092751dc2b7c83b951f1b38398e89e40e597e54600',
        ],
        pathPrefixes: ['/article/'],
      },
      () => import('./d01eb1fd672cc877.mjs')
    ),
    entry(
      '1603e52768845329a3673187',
      'swast',
      {
        hosts: [
          '8b5db38242d820da550ab9431db868aaed3ca1af4bf04ee9785c6dc36f0b839a',
        ],
        requiredClasses: {
          all: ['article-container'],
        },
      },
      () => import('./67605badf4886649.mjs')
    ),
    entry(
      'f89f7e00e70d854cd83d902f',
      'swast',
      {
        hosts: [
          '118cf17636269a77fe7a084c1579a1668f18230cc85ac873b58b8dfce031bfd7',
        ],
        pathPrefixes: ['/t/'],
        requiredClasses: {
          all: ['header', 'topic_content'],
        },
      },
      () => import('./2c71d73657948ac0.mjs')
    ),
    entry(
      'eb14b45fe0743f29ab444c51',
      'swast',
      {
        hosts: [
          '1876d23730e4308d440d187abbb90be95bcaf338a35a7254203f1183e95fb34e',
        ],
      },
      () => import('./5004a6d995b73f02.mjs')
    ),
    entry(
      '27ed5e6510316cba4fd472ff',
      'swast',
      {
        hosts: [
          'd1ac5569d342a5d6b9f4a537fc0fc530108bfbe7720ded9176d0805a81466bd0',
        ],
        pathPrefixes: ['/s'],
      },
      () => import('./487e6b45eed7dce9.mjs')
    ),
    entry(
      '2e558afae1bc684a7f743f40',
      'swast',
      {
        hosts: [
          'ecb29fe71dc8ac1ccc3afb52c29e2c445f955af5bd579626d9f708811577ea44',
        ],
        pathPrefixes: ['/read.php'],
        requiredClasses: {
          all: ['tpc_content', 'tiptop'],
        },
      },
      () => import('./d1c172996504ff75.mjs')
    ),
    entry(
      'a0ec21e3609c60c304f23f10',
      'swast',
      {
        hosts: [
          'a2b2fca6c7923b52be37b7b6a40d9ccd40a7caf3a0df7023c55f90207745c54c',
          'a2b2fca6c7923b52be37b7b6a40d9ccd40a7caf3a0df7023c55f90207745c54c',
        ],
      },
      () => import('./4bfba49dfe9ca3b4.mjs')
    ),
    entry(
      'eda23dd021ce3b1a220462fa',
      'swast',
      {
        hosts: [
          '503b39abb88de17d855ac1409a4fb1c14c8158ced222e5fd039846ebb28979f0',
        ],
        requiredClasses: {
          all: ['post-card', 'post-meta'],
        },
      },
      () => import('./36a459c0c17bdab7.mjs')
    ),
    entry(
      '1f041b55234c2d318fdbf7d1',
      'swast',
      {
        hosts: [
          '895b31321d533e337aa3d2f4bc1c9d45171f0ca7706646b78a67fce22f3ad17a',
        ],
        pathPrefixes: ['/explore/', '/discovery/item/'],
        requiredClasses: {
          any: ['note-container', 'narmal-note-container'],
        },
      },
      () => import('./bc2717df2e7c10e5.mjs')
    ),
    entry(
      '7f7895e9fc70bbf430e7b85a',
      'swast',
      {
        hosts: [
          '20a72385995e350a8f5ca571217eae16caee4164264a723c1c1fbcea80aede20',
        ],
        pathPrefixes: ['/post/'],
      },
      () => import('./ff277b4346feb945.mjs')
    ),
    entry(
      '87a9838387a5cdb09ad1563e',
      'swast',
      {
        hosts: [
          'f6490b333d7ee0d16cec1f3f55d4505b517e1e609116559f624fe01697e3eb8d',
        ],
        pathPrefixes: ['/post/'],
        requiredClasses: {
          all: ['post-title', 'post-content'],
        },
      },
      () => import('./a0f0250dd4d537c9.mjs')
    ),
    entry(
      'e1c3a4f5deb5f81d2482d4fa',
      'swast',
      {
        hosts: [
          '50b3c3fcf76ce0ae8a48e6e81f03006b8db500ddb72cebda8d9d4e3a3f77e0d0',
        ],
        pathPrefixes: ['/share/'],
      },
      () => import('./996d06f7f01b62ed.mjs')
    ),
    entry(
      '69376533f64c725e8df3bc2f',
      'swast',
      {
        hosts: [
          '59cf4d87fd5302e233905ac4d95e476d57a7dbd02745edc5e73da7d4746d01eb',
        ],
        requiredClasses: {
          all: [_siteText3 + '-doc-content'],
        },
      },
      () => import('./10dae569df79f324.mjs')
    ),
    entry(
      '2ffb6b05f6620d65a785a7f7',
      'swast',
      {
        hosts: [
          'cb9d8f08590ca286479e7d74a38f9acc13f5869d24d8ee31ac7caccfe84a1794',
        ],
        pathPrefixes: ['/p/'],
        requiredClasses: {
          all: [
            'Post-content',
            'Post-Header',
            'Post-Title',
            'Post-RichTextContainer',
          ],
        },
      },
      () => import('./8dfa676d8a88a9e2.mjs')
    ),
    entry(
      '8b284e5e34757ba6508eb61f',
      'swast',
      {
        hosts: [
          '6b9664258ab6a4e2489dd224e9e0e998d55ce251ec8b0fd3a3b94e2881f9040f',
        ],
        pathPrefixes: ['/question/'],
        requiredClasses: {
          all: [
            'QuestionHeader-title',
            'AnswerItem',
            'RichContent-inner',
            'RichText',
          ],
        },
      },
      () => import('./b5c5910b74c5a274.mjs')
    ),
    entry(
      '471454afa7d37cb39ced1767',
      'swast',
      {
        hosts: [
          '6b9664258ab6a4e2489dd224e9e0e998d55ce251ec8b0fd3a3b94e2881f9040f',
        ],
        pathPrefixes: ['/question/'],
        requiredClasses: {
          all: ['QuestionHeader-title', 'AnswerItem'],
        },
      },
      () => import('./38171422df7bd264.mjs')
    ),
    entry(
      'cf101f6b366959984e5908d0',
      'components',
      {
        order: 114,
      },
      () => import('./510b0fb8b10cd16a.mjs')
    ),
    entry(
      '2eeea3c8800599acf219843a',
      'components',
      {
        order: 115,
      },
      () => import('./5aca3e2de0a5d2e8.mjs')
    ),
    entry(
      '534074c2a92e42d5ecdc235e',
      'components',
      {
        order: 116,
      },
      () => import('./345302cbf29e50d1.mjs')
    ),
    entry(
      'fa6dac6ca3de32ca70a6dd7b',
      'components',
      {
        order: 117,
      },
      () => import('./f330888735042ffc.mjs')
    ),
    entry(
      'd78834aac19c9e3f341d2d48',
      'base',
      {
        order: 118,
      },
      () => import('./ef4d93f375d5c79f.mjs')
    ),
  ],
  (entry) => entry.load(),
  (host) => bytesToHex(sha256(utf8ToBytes(host)))
);

async function parseWebpage(input, options) {
  const source =
    typeof input === 'string'
      ? new DOMParser().parseFromString(input, 'text/html')
      : input;
  let element;
  if ('documentElement' in source) {
    expandShadowDom(source);
    element = new DomHtmlElement(source.body);
  } else {
    element = source;
  }
  return parseWebpage$1(element, {
    url: options.url,
    parseTime:
      options.parseTime ?? ((value, format) => dayjs(value, format).valueOf()),
    rules,
  });
}

export {
  HtmlNodeType,
  admonitionElement,
  blockquoteElement,
  blocks,
  boldMark,
  breakElement,
  codeBlockElement,
  codeMark,
  flowContent,
  headingContent,
  headingElement,
  imageElement,
  imageGalleryElement,
  isListItemElement,
  linkMark,
  listElement,
  listItemElement,
  livePhotoElement,
  mathBlockElement,
  mathInlineElement,
  paragraphElement,
  parseWebpage,
  referenceCardElement,
  tableCellElement,
  tableElement,
  tableRowElement,
  textElement,
  videoElement,
};
