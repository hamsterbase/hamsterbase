import type { ParsedSnapshot } from './types';

function absoluteUrl(value: string, base?: string): string | undefined {
  if (/^(data|blob|about):/i.test(value) || value.startsWith('#')) return value;
  try {
    return base ? new URL(value, base).href : new URL(value).href;
  } catch {
    return undefined;
  }
}

function dataUrl(resource: ParsedSnapshot['resources'][number]): string {
  if (resource.data.type === 'base64') {
    return `data:${resource.mime};base64,${resource.data.value.replace(/\s/g, '')}`;
  }
  return `data:${resource.mime};charset=utf-8,${encodeURIComponent(resource.data.value)}`;
}

function createResolver(snapshot: ParsedSnapshot) {
  const resources = new Map<string, ParsedSnapshot['resources'][number]>();
  for (const resource of snapshot.resources) {
    resources.set(resource.url, resource);
    const normalized = absoluteUrl(resource.url, snapshot.main.url);
    if (normalized) resources.set(normalized, resource);
  }

  return (value: string, base = snapshot.main.url): string | undefined => {
    const trimmed = value.trim();
    if (/^(data|blob|about):/i.test(trimmed) || trimmed.startsWith('#')) return trimmed;
    const resolved = absoluteUrl(trimmed, base);
    if (!resolved) return undefined;
    const resource = resources.get(resolved) ?? resources.get(trimmed);
    if (!resource) return undefined;
    return dataUrl(resource);
  };
}

function rewriteCss(css: string, resolve: (url: string) => string | undefined): string {
  return css.replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi, (original, _quote: string, url: string) => {
    const replacement = resolve(url);
    return replacement ? `url("${replacement.replace(/"/g, '%22')}")` : original;
  });
}

function rewriteSrcset(value: string, resolve: (url: string) => string | undefined): string {
  // HTML 的 srcset URL 读取到 ASCII 空白为止，只有末尾的逗号才是分隔符。
  const urlTokens = /[^,\t\n\f\r ][^\t\n\f\r ]*/g;
  // 描述符读到下一个逗号为止，括号内的逗号除外。
  const descriptors = /(?:[^,(]|\([^)]*(?:\)|$))*,?/y;
  let rewritten = '';
  let copiedThrough = 0;

  for (let match = urlTokens.exec(value); match; match = urlTokens.exec(value)) {
    const tokenEnd = urlTokens.lastIndex;
    let urlEnd = tokenEnd;
    while (value[urlEnd - 1] === ',') urlEnd--;
    const url = value.slice(match.index, urlEnd);
    rewritten += value.slice(copiedThrough, match.index) + (resolve(url) ?? url);
    copiedThrough = urlEnd;

    if (urlEnd === tokenEnd) {
      descriptors.lastIndex = tokenEnd;
      descriptors.exec(value);
      urlTokens.lastIndex = descriptors.lastIndex;
    }
  }

  return rewritten + value.slice(copiedThrough);
}

function sanitizeDocument(document: Document): void {
  document.querySelectorAll('script, iframe, frame, object, embed, base').forEach((node) => node.remove());
  document.querySelectorAll('*').forEach((element) => {
    const snapshot = [...element.attributes];
    for (const attribute of snapshot) {
      if (/^on/i.test(attribute.name)) element.removeAttribute(attribute.name);
    }
  });
  document.querySelectorAll('form').forEach((form) => {
    form.removeAttribute('action');
    form.removeAttribute('method');
  });
}

const offlineCsp = [
  "default-src 'none'",
  "style-src 'unsafe-inline' data:",
  'img-src data: blob:',
  'font-src data: blob:',
  'media-src data: blob:',
  "form-action 'none'",
  "navigate-to 'none'",
].join('; ');

export function transformSnapshot(snapshot: ParsedSnapshot): Document {
  if (snapshot.main.data.type !== 'text') {
    throw new Error(`Snapshot main resource must be text, received ${snapshot.main.mime}`);
  }
  const document = new DOMParser().parseFromString(snapshot.main.data.value, 'text/html');
  const resolve = createResolver(snapshot);

  document.querySelectorAll('link[href]').forEach((link) => {
    const rel = link.getAttribute('rel')?.toLowerCase().split(/\s+/) ?? [];
    if (rel.includes('stylesheet')) {
      const href = link.getAttribute('href');
      const resourceUrl = href ? absoluteUrl(href, snapshot.main.url) : undefined;
      const resource = resourceUrl
        ? snapshot.resources.find((candidate) => absoluteUrl(candidate.url, snapshot.main.url) === resourceUrl)
        : undefined;
      if (resource?.data.type === 'text') {
        const style = document.createElement('style');
        style.textContent = rewriteCss(resource.data.value, (url) => resolve(url, resource.url));
        link.replaceWith(style);
        return;
      }
    }
    link.remove();
  });

  document.querySelectorAll('style').forEach((style) => {
    style.textContent = rewriteCss(style.textContent ?? '', resolve);
  });
  document.querySelectorAll<HTMLElement>('[style]').forEach((element) => {
    const style = element.getAttribute('style');
    if (style) element.setAttribute('style', rewriteCss(style, resolve));
  });

  const resourceAttributes = [
    ['img', 'src'],
    ['source', 'src'],
    ['video', 'src'],
    ['video', 'poster'],
    ['audio', 'src'],
    ['track', 'src'],
    ['input[type="image"]', 'src'],
    ['image', 'href'],
    ['image', 'xlink:href'],
  ] as const;
  for (const [selector, attribute] of resourceAttributes) {
    document.querySelectorAll(selector).forEach((element) => {
      const value = element.getAttribute(attribute);
      if (!value) return;
      const replacement = resolve(value);
      if (replacement) element.setAttribute(attribute, replacement);
      else element.removeAttribute(attribute);
    });
  }
  document.querySelectorAll('[srcset]').forEach((element) => {
    const value = element.getAttribute('srcset');
    if (value) element.setAttribute('srcset', rewriteSrcset(value, resolve));
  });

  sanitizeDocument(document);
  document.querySelectorAll('meta[http-equiv]').forEach((meta) => {
    if (meta.getAttribute('http-equiv')?.toLowerCase() === 'content-security-policy') meta.remove();
  });
  const meta = document.createElement('meta');
  meta.setAttribute('http-equiv', 'Content-Security-Policy');
  meta.setAttribute('content', offlineCsp);
  document.head.prepend(meta);
  document.querySelectorAll('meta[http-equiv]').forEach((meta) => {
    if (meta.getAttribute('http-equiv')?.toLowerCase() === 'content-type') meta.remove();
  });
  if (!document.head.querySelector('meta[charset]')) {
    const charset = document.createElement('meta');
    charset.setAttribute('charset', 'UTF-8');
    document.head.prepend(charset);
  }

  return document;
}
