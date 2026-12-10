import { Parser } from 'htmlparser2';
import { hasOwn } from '@/base/utils/hasOwn';
import { parseSnapshot } from '@hamsterbase-vendor/snapshot-to-html/parse';
import type { SnapshotFormat } from '@hamsterbase-vendor/snapshot-to-html';

const hidden = new Set([
  'head',
  'title',
  'style',
  'script',
  'noscript',
  'template',
  'svg',
  'iframe',
  'canvas',
]);
const blocks = new Set(
  'address article aside blockquote br dd div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul'.split(
    ' ',
  ),
);

// 只解析主文档字符，不创建 DOM，也不会执行脚本或请求嵌入资源。
self.onmessage = ({ data }: MessageEvent<{ bytes: ArrayBuffer; format: SnapshotFormat }>) => {
  try {
    const { main } = parseSnapshot(data.bytes, data.format);
    const parts: string[] = [];
    let hiddenDepth = 0;
    const parser = new Parser({
      onopentag(tag, attrs) {
        if (
          hiddenDepth ||
          hidden.has(tag) ||
          hasOwn(attrs, 'hidden') ||
          attrs['aria-hidden'] === 'true'
        )
          hiddenDepth++;
        else if (blocks.has(tag)) parts.push(' ');
      },
      ontext(value) {
        if (!hiddenDepth) parts.push(value);
      },
      onclosetag(tag) {
        if (hiddenDepth) hiddenDepth--;
        else if (blocks.has(tag)) parts.push(' ');
      },
    });
    parser.end(main.data.value);
    self.postMessage({ body: parts.join('').replace(/\s+/gu, ' ').trim() });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
