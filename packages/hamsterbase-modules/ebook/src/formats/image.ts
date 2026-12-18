import type { ResourceData } from '../types.js';
import { dataView, limit, escaped, bytes, utf8 } from '../core/common.js';
import { Lexer } from '../markup/xml.js';
function safeSvg(raw: Uint8Array, maxPixels: number): ResourceData {
  const tags = new Set(
    'svg g path defs symbol use rect circle ellipse line polyline polygon text tspan title desc lineargradient radialgradient stop clippath'.split(
      ' '
    )
  );
  const names: Record<string, string> = {
    lineargradient: 'linearGradient',
    radialgradient: 'radialGradient',
    clippath: 'clipPath',
    viewbox: 'viewBox',
    preserveaspectratio: 'preserveAspectRatio',
    gradientunits: 'gradientUnits',
    gradienttransform: 'gradientTransform',
  };
  const attrs = new Set(
    'id viewbox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points fill fill-rule stroke stroke-width stroke-linecap stroke-linejoin opacity transform preserveaspectratio gradientunits gradienttransform offset stop-color stop-opacity clip-path href xlink:href'.split(
      ' '
    )
  );
  const stack: string[] = [];
  let out = '',
    skip = 0,
    width = 300,
    height = 150,
    root = false;
  for (const t of new Lexer(0, undefined, false).write(
    utf8.decode(raw),
    true
  )) {
    if (skip) {
      if (t.kind === 'start' && !t.empty) skip++;
      if (t.kind === 'end') skip--;
      continue;
    }
    if (t.kind === 'text') {
      if (stack.length) out += escaped(t.value);
      continue;
    }
    if (!tags.has(t.name)) {
      if (t.kind === 'start' && !t.empty) skip = 1;
      continue;
    }
    const tag = names[t.name] || t.name;
    if (t.kind === 'end') {
      const i = stack.lastIndexOf(tag);
      if (i >= 0) while (stack.length > i) out += '</' + stack.pop() + '>';
      continue;
    }
    if (!root) {
      if (tag !== 'svg') continue;
      root = true;
      const box = (t.attrs.viewbox || '').split(/[ ,]+/).map(Number);
      width = parseFloat(t.attrs.width) || box[2] || 300;
      height = parseFloat(t.attrs.height) || box[3] || 150;
      limit(
        width > 0 && height > 0 && width * height <= maxPixels,
        'SVG 超过解码像素上限'
      );
    }
    if (!stack.length && tag !== 'svg') continue;
    out +=
      '<' + tag + (tag === 'svg' ? ' xmlns="http://www.w3.org/2000/svg"' : '');
    for (const [k, v] of Object.entries(t.attrs)) {
      if (!attrs.has(k) || /[\\<>]/.test(v)) continue;
      if ((k === 'href' || k === 'xlink:href') && !/^#[\w.-]+$/.test(v))
        continue;
      if (/url\s*\(/i.test(v) && !/^url\(#[\w.-]+\)$/.test(v)) continue;
      out +=
        ' ' +
        (k === 'xlink:href' ? 'href' : names[k] || k) +
        '="' +
        escaped(v) +
        '"';
    }
    out += '>';
    if (t.empty) out += '</' + tag + '>';
    else {
      stack.push(tag);
      limit(stack.length < 128, 'SVG 嵌套过深');
    }
  }
  while (stack.length) out += '</' + stack.pop() + '>';
  return {
    bytes: bytes.encode(out),
    mediaType: 'image/svg+xml',
    width,
    height,
  };
}
export function imageInfo(
  data: Uint8Array,
  type: string,
  maxPixels: number
): ResourceData {
  const v = dataView(data);
  let width = 0,
    height = 0;
  if (type === 'image/svg+xml') return safeSvg(data, maxPixels);
  if (data.length >= 26 && v.getUint16(0) === 0x424d) {
    type = 'image/bmp';
    width = v.getInt32(18, true);
    height = Math.abs(v.getInt32(22, true));
  } else if (data.length >= 24 && v.getUint32(0) === 0x89504e47) {
    type = 'image/png';
    width = v.getUint32(16);
    height = v.getUint32(20);
  } else if (data.length >= 10 && v.getUint16(0) === 0x4749) {
    type = 'image/gif';
    width = v.getUint16(6, true);
    height = v.getUint16(8, true);
  } else if (data.length >= 4 && v.getUint16(0) === 0xffd8) {
    type = 'image/jpeg';
    let i = 2;
    while (i + 8 < data.length && data[i] === 255) {
      const marker = data[++i];
      i++;
      if (marker === 255 || marker === 216) {
        i--;
        continue;
      }
      if (marker === 218 || marker === 217) break;
      if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker)) {
        height = v.getUint16(i + 3);
        width = v.getUint16(i + 5);
        break;
      }
      const length = v.getUint16(i);
      if (length < 2) break;
      i += length;
    }
  } else if (data.length >= 30 && v.getUint32(8) === 0x57454250) {
    type = 'image/webp';
    const kind = v.getUint32(12);
    if (kind === 0x56503858) {
      width = 1 + (v.getUint32(24, true) & 0xffffff);
      height = 1 + (data[27] | (data[28] << 8) | (data[29] << 16));
    }
    if (kind === 0x56503820) {
      width = v.getUint16(26, true) & 0x3fff;
      height = v.getUint16(28, true) & 0x3fff;
    }
    if (kind === 0x5650384c) {
      const n = v.getUint32(21, true);
      width = 1 + (n & 0x3fff);
      height = 1 + ((n >>> 14) & 0x3fff);
    }
  }
  if (type.startsWith('image/') && type !== 'image/svg+xml')
    limit(
      width > 0 && height > 0 && width * height <= maxPixels,
      '图片尺寸未知或超过解码像素上限'
    );
  return { bytes: data, mediaType: type, ...(width ? { width, height } : {}) };
}
