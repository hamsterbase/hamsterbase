import { EbookError } from '../core/common.js';
import type { BookSelection, ReaderStyleOptions } from '../types.js';

// Client rectangles already account for columns, inner scrolling and fixed-page zoom.
export function hostRect(
  frame: HTMLIFrameElement,
  rect: BookSelection['rect']
) {
  const box = frame.getBoundingClientRect();
  const sx = box.width / frame.clientWidth;
  const sy = box.height / frame.clientHeight;
  return {
    left: box.left + rect.left * sx,
    top: box.top + rect.top * sy,
    width: rect.width * sx,
    height: rect.height * sy,
  };
}

// 只扩展纸面。正文、分页测量和滚动条仍使用宿主的内容区，批注坐标则相对整个 iframe。
export function fitPageSurface(
  container: HTMLElement,
  frame: HTMLIFrameElement,
  notes: HTMLElement,
  port: HTMLElement,
  paginated: boolean
) {
  const css = container.ownerDocument.defaultView!.getComputedStyle(container);
  const top = paginated ? parseFloat(css.paddingTop) : 0;
  const right = paginated ? parseFloat(css.paddingRight) : 0;
  const bottom = paginated ? parseFloat(css.paddingBottom) : 0;
  const left = paginated ? parseFloat(css.paddingLeft) : 0;
  Object.assign(frame.style, {
    position: 'absolute',
    left: -left + 'px',
    top: -top + 'px',
    width: `calc(100% + ${left + right}px)`,
    height: `calc(100% + ${top + bottom}px)`,
  });
  notes.style.inset = `${-top}px ${-right}px ${-bottom}px ${-left}px`;
  port.toggleAttribute('data-turn-container', paginated);
  Object.assign(port.style, {
    position: 'absolute',
    inset: `${top}px ${right}px ${bottom}px ${left}px`,
    width: 'auto',
    height: 'auto',
  });
}

export function applyFrameStyle(doc: Document, style: ReaderStyleOptions) {
  const root = doc.documentElement;
  const attributes = style.rootAttributes || {};
  for (const attr of Array.from(root.attributes))
    if (/^data-|^lang$|^dir$/.test(attr.name) && !(attr.name in attributes))
      root.removeAttribute(attr.name);
  for (const [k, v] of Object.entries(attributes))
    if (/^(?:data-[\w-]+|lang|dir)$/.test(k) && root.getAttribute(k) !== v)
      root.setAttribute(k, v);
  const theme = doc.getElementById('theme')!;
  const css = (style.cssText || '') + (style.imageCss || '');
  if (theme.textContent !== css) theme.textContent = css;
}

// Some WebKit versions suppress host listeners in script-disabled frames.
export function supportsFrameEvents(target: EventTarget) {
  let delivered = false;
  const probe = () => {
    delivered = true;
  };
  target.addEventListener('ebook-probe', probe);
  target.dispatchEvent(new Event('ebook-probe'));
  target.removeEventListener('ebook-probe', probe);
  return delivered;
}

// Both scroll heights and page starts depend on the built-in paragraph rules.
export const layoutVersion = 5;
const geometry = `
*{box-sizing:border-box}
html,body{margin:0;width:100%;height:100%;overflow:hidden}
#port{position:relative;width:100%;height:100%;overflow:auto;overflow-anchor:none;scrollbar-width:none}
#port::-webkit-scrollbar{display:none}
[data-pdf-translation]{scrollbar-color:color-mix(in srgb,currentColor 42%,transparent) transparent;scrollbar-width:thin}
#port[data-touch-selection],#port[data-touch-selection] *{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none;-webkit-user-drag:none}
[data-selection-handle]{position:absolute;display:grid;place-items:center;width:44px;height:44px;transform:translate(-50%,-50%);pointer-events:auto;touch-action:none;-webkit-touch-callout:none}
[data-selection-handle]::after{content:"";width:var(--grip-size);height:var(--grip-size);border-radius:0 50% 50% 50%;background:currentColor;opacity:.9}
[data-selection-handle][data-left]::after{border-radius:50% 0 50% 50%}
[data-selection-handle][data-above]::after{transform:scaleY(-1)}
[data-adjusting] > [data-selection-handle]{pointer-events:none}
[data-selection-lens]{position:absolute;inset:0 auto auto 0;overflow:hidden;border-radius:50%;box-shadow:0 2px 10px #0004;outline:1px solid color-mix(in srgb,currentColor 30%,transparent)}
[data-selection-lens]::after{content:"";position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:1.5px;height:var(--caret-height,0px);background:currentColor}
#pages{position:relative}
article{display:flow-root;position:relative;overflow-wrap:anywhere}
article.fixed{margin:0 auto;flex:none;overflow:hidden}
img,svg{max-width:100%}
article [data-hb-href],article [data-hb-ext]{cursor:pointer}
article [data-hb-align=center]{text-align:center}
article [data-hb-align=right]{text-align:right}
#overlay{position:fixed;inset:0;pointer-events:none;overflow:hidden}
#overlay i{position:absolute;pointer-events:none}
#overlay [data-style=underline]{border-bottom:2px solid var(--mark-color,#b4811e)}
#overlay [data-style=wavy]::after{content:"";position:absolute;inset:auto 0 -2px;height:5px;background:var(--mark-color,#b4811e);--wave:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='5'%3E%3Cpath d='M0 2.5Q4 -.7 8 2.5T16 2.5' fill='none' stroke='black' stroke-width='1.6'/%3E%3C/svg%3E");-webkit-mask:var(--wave) repeat-x;mask:var(--wave) repeat-x}
#overlay [data-style=highlight]{background:var(--mark-color,#ffda40);opacity:.45;border-radius:2px}
#pages.flow-pages{column-fill:auto;overflow:visible;position:relative}
#pages [data-text-piece]{display:contents}
#pages.flow-pages [data-reflow-skip]{display:none!important}
#pages.scroll-flow [data-reflow-skip]{content-visibility:auto;contain-intrinsic-size:auto var(--reflow-estimate,1em)}
#pages.flow-pages article.flow{display:block;position:static;padding:0!important}
.flow p{margin-block:0 var(--paragraph-spacing,0.6em)}
article.flow p[data-prose=en],article.flow p[data-prose=zh]{text-align:var(--prose-align,justify);widows:2;orphans:2}
article.flow p[data-prose=en]{-webkit-hyphens:auto;hyphens:auto}
article.flow p[data-prose=zh]{line-break:strict;text-spacing-trim:trim-start;text-autospace:ideograph-alpha ideograph-numeric}
#pages:not([data-reflow-preview]) .flow p[data-pretty]{text-wrap-style:pretty}
/* WebKit 的 pretty 会把中文短段落提前折行，两端对齐时字距过大。 */
@supports (font:-apple-system-body){
  #pages .flow p[data-pretty][data-prose=zh]{text-wrap-style:auto}
}
article.flow:not([data-custom-indent]) p[data-prose=en]{--paragraph-indent:1.5em}
.flow p[data-indent],.flow[data-custom-indent] p[data-prose]{text-indent:var(--paragraph-indent,2em)}
.flow[data-custom-indent] [data-publisher-indent]{display:none}
#pages .flow p[data-continued],#pages .flow p[data-hb-continued]{text-indent:0}
#pages [data-join-wrapper],#pages.flow-pages article.flow[data-join-wrapper]{display:contents}
article.flow p[data-join-end],article.flow p[data-join-start]{display:inline;margin:0}
article.flow p[data-join-end][data-indent]:not([data-join-start]):not([data-continued]):not([data-hb-continued])::before,.flow[data-custom-indent] p[data-join-end][data-prose]:not([data-join-start]):not([data-continued]):not([data-hb-continued])::before{content:"";display:inline-block;width:var(--paragraph-indent,2em)}
article.flow p[data-join-start]:not([data-join-end])::after{content:"";display:block;margin-block-end:var(--paragraph-spacing,.6em)}
.scroll-flow article.flow{padding:0!important}

article.flow h1,article.flow h2,article.flow h3,article.flow h4,article.flow h5,article.flow h6{break-after:avoid}
article.flow img,article.flow svg{max-width:100%;max-height:var(--page-content-height,90vh);object-fit:contain}
article.flow img:not([data-hb-h]){height:auto}
#pages.flow-pages [data-media-page]{break-before:column;break-after:column}
#pages.flow-pages [data-media-page] img,#pages.flow-pages [data-media-page] svg{display:block;margin:auto;max-height:var(--page-content-height);width:auto;height:auto}
article.flow{line-break:auto;overflow-wrap:break-word}

[data-translation=translated]{display:block;white-space:pre-wrap;overflow-wrap:anywhere}
[data-translation=translated][data-mode=bilingual]{margin-block-start:.25em;opacity:.82}
.translation-progress{position:fixed;overflow:hidden;pointer-events:none;display:grid;place-content:center}
.translation-progress span{width:32px;height:32px;background:Canvas;border:3px solid transparent;border-color:color-mix(in srgb,currentColor 25%,Canvas);border-top-color:currentColor;border-radius:50%;box-shadow:0 0 0 6px Canvas}
@media(prefers-reduced-motion:no-preference){
  .translation-progress{background:linear-gradient(110deg,transparent 35%,color-mix(in srgb,currentColor 7%,transparent),transparent 65%) 100% 0/250% 100%;animation:translate-sweep 1.8s ease-in-out infinite}
  .translation-progress span{animation:translate-spin .8s linear infinite}
}
@keyframes translate-sweep{to{background-position:0 0}}
@keyframes translate-spin{to{transform:rotate(1turn)}}
[data-translation=failed]{position:absolute;display:inline-grid;place-content:center;margin-inline-start:.2em;margin-block-start:.5em;margin-block-start:calc(.5lh - .375em);width:.75em;height:.75em;border:0;background:transparent;padding:0;cursor:pointer;color:#c24032}
[data-retry]{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;margin:0}
[data-translation=failed]:focus-within{outline:2px solid currentColor}
[data-translation=failed]::before{content:"↻";font:17px/1 system-ui}
[data-pdf-translation]{position:absolute;inset:0 0 0 auto;overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere;padding:1em;background:Canvas;border-left:1px solid color-mix(in srgb,currentColor 18%,transparent)}
article [data-pdf-tile]{position:absolute;max-width:none;pointer-events:none;user-select:none}
article [data-hb-char]{display:contents;user-select:text}
article [data-hb-char]>span{position:absolute;white-space:pre;pointer-events:auto;color:transparent;line-height:1;transform-origin:0 0;font-family:sans-serif}
article [data-link]{position:absolute;cursor:pointer}
`;

export function createReadingFrame(
  container: HTMLElement,
  css: string,
  signal: AbortSignal,
  interactive = false
) {
  const frame = container.ownerDocument.createElement('iframe');
  frame.title = '电子书正文';
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.style.cssText = 'display:block;border:0;width:100%;height:100%';
  const frameUrl = URL.createObjectURL(
    new Blob(
      [
        "<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'none'; base-uri 'none'; form-action 'none'; img-src blob: data:; style-src 'unsafe-inline'; font-src blob: data:\"><style>" +
          geometry +
          '</style><style id="theme">' +
          css.replace(/</g, '\\3c ') +
          '</style></head><body><main id="port"><div id="pages"></div></main><div id="overlay"></div></body></html>',
      ],
      { type: 'text/html' }
    )
  );
  const loaded = new Promise<void>((resolve, reject) => {
    frame.onload = () => {
      // Some WebKit builds also block the parent's addEventListener callbacks.
      // Reload only the empty SDK shell, before inserting any book content.
      // CSP still forbids all scripts in it. Background pagination never needs this.
      if (
        interactive &&
        !signal.aborted &&
        frame.contentDocument &&
        !frame.sandbox.contains('allow-scripts') &&
        !supportsFrameEvents(frame.contentDocument)
      ) {
        frame.sandbox.add('allow-scripts');
        frame.src = frameUrl;
        return;
      }
      frame.onload = null;
      resolve();
    };
    frame.onerror = () =>
      reject(new EbookError('unsupported', '阅读沙箱加载失败'));
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  frame.src = frameUrl;
  const surface = container.ownerDocument.createElement('div');
  surface.style.cssText =
    'position:relative;display:block;width:100%;height:100%';
  const notes = container.ownerDocument.createElement('div');
  notes.style.cssText =
    'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  surface.append(frame, notes);
  container.append(surface);
  return { surface, notes, frame, frameUrl, loaded };
}
