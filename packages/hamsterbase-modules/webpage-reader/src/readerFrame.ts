import { expandSnapshotBlobParts, type SnapshotInlinePayloads } from './payloads.js';

/**
 * WebKit 只在 iframe 允许脚本时才执行父页面注册的事件监听，滚动、点按和选区都依赖它。
 * 正文与应用同源，允许脚本后由以下两道限制保证网页自身的脚本不会执行：
 * `createReaderFrameUrl` 写入的 CSP，以及 `restrictReaderFrameNavigation` 禁止 iframe 离开正文。
 */
const scriptedFrame = typeof navigator !== 'undefined' && !!navigator.vendor?.startsWith('Apple');

export const readerFrameSandbox = scriptedFrame
  ? 'allow-same-origin allow-scripts'
  : 'allow-same-origin';

const contentPolicy =
  "script-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'";

/** 把正文转成 iframe 地址。CSP 紧跟 doctype，先于网页的任何内容生效。 */
export function createReaderFrameUrl(
  html: string,
  inlinePayloads?: SnapshotInlinePayloads,
): string {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '<!doctype html>';
  const content = html.startsWith(doctype) ? html.slice(doctype.length) : html;
  const policy = `<meta http-equiv="Content-Security-Policy" content="${contentPolicy}">`;
  const parts: BlobPart[] = [doctype, policy, ...expandSnapshotBlobParts(content, inlinePayloads)];
  return URL.createObjectURL(new Blob(parts, { type: 'text/html' }));
}

/**
 * 在应用启动时调用。外部页面不受正文的 CSP 约束，一旦在 iframe 中打开并执行脚本，
 * 就能调用 iOS 原生桥接，因此只允许 iframe 显示应用生成的正文。
 */
export function restrictReaderFrameNavigation(): void {
  if (!scriptedFrame) return;
  const meta = document.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content = 'frame-src blob:';
  document.head.append(meta);
}
