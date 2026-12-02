import { parseMhtml, type IMHtmlMedia } from '@hamsterbase-vendor/mhtml2html';
import {
  parseBplist,
  type IWebArchiveResource,
  type ParsedWebArchive,
} from '@hamsterbase-vendor/node-bplist-parser';
import type { ParsedSnapshot, SnapshotFormat, SnapshotResource, SnapshotResourceData } from './types';

const decoder = new TextDecoder();

function bytesToBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < view.length; offset += chunkSize) {
    binary += String.fromCharCode(...view.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function sourceUrlFromHtml(html: string): string | undefined {
  const singleFile = html.match(
    /<!--\s*Page saved with SingleFile\s*url:\s*(.*?)\s*saved date:\s*(.*?)\s*-->/s,
  );
  if (singleFile?.[1]) return singleFile[1].trim();
  const bookmark = html.match(/<!--\s*Hamsterbase_bookmark_link:\s*(.*?)\s*-->/);
  return bookmark?.[1]?.trim();
}

function parseHtml(input: ArrayBuffer, sourceUrl?: string): ParsedSnapshot {
  const html = decoder.decode(input);
  return {
    main: {
      url: sourceUrlFromHtml(html) ?? sourceUrl ?? '',
      mime: 'text/html',
      data: { type: 'text', value: html },
    },
    resources: [],
  };
}

function mhtmlData(media: IMHtmlMedia): SnapshotResourceData {
  return media.encoding === 'base64'
    ? { type: 'base64', value: media.data }
    : { type: 'text', value: media.data };
}

function mhtmlMainText(main: IMHtmlMedia): string {
  if (main.encoding !== 'base64') return main.data;
  const bytes = Uint8Array.from(atob(main.data), (char) => char.charCodeAt(0));
  try {
    return new TextDecoder(main.charset).decode(bytes);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return decoder.decode(bytes);
  }
}

function parseMhtmlSnapshot(input: ArrayBuffer): ParsedSnapshot {
  const parsed = parseMhtml(decoder.decode(input));
  const main = parsed.media[parsed.index];
  if (!main) throw new Error(`MHTML main resource was not found: ${parsed.index}`);

  const date = parsed.headers.Date ? Date.parse(parsed.headers.Date) : Number.NaN;
  return {
    main: {
      url: parsed.index,
      ...(main.id ? { contentId: main.id } : {}),
      mime: main.type,
      data: { type: 'text', value: mhtmlMainText(main) },
    },
    resources: Object.entries(parsed.media)
      .filter(([url]) => url !== parsed.index)
      .map(([url, media]) => ({
        url,
        ...(media.id ? { contentId: media.id } : {}),
        mime: media.type,
        data: mhtmlData(media),
      })),
    createdAt: Number.isNaN(date) ? undefined : date,
  };
}

function webArchiveResource(resource: IWebArchiveResource): SnapshotResource {
  const mime = resource.WebResourceMIMEType || 'application/octet-stream';
  const isText = mime.startsWith('text/') || mime === 'application/javascript' || mime === 'image/svg+xml';
  return {
    url: resource.WebResourceURL,
    mime,
    data: isText
      ? { type: 'text', value: decoder.decode(resource.WebResourceData) }
      : { type: 'base64', value: bytesToBase64(resource.WebResourceData) },
  };
}

function parseWebArchive(input: ArrayBuffer): ParsedSnapshot {
  const parsed = parseBplist(input) as ParsedWebArchive;
  const main = parsed.WebMainResource;
  return {
    main: {
      url: main.WebResourceURL,
      mime: main.WebResourceMIMEType || 'text/html',
      data: { type: 'text', value: decoder.decode(main.WebResourceData) },
    },
    resources: (parsed.WebSubresources ?? []).map(webArchiveResource),
  };
}

export function parseSnapshot(
  input: ArrayBuffer,
  format: SnapshotFormat,
  sourceUrl?: string,
): ParsedSnapshot {
  switch (format) {
    case 'html':
      return parseHtml(input, sourceUrl);
    case 'mhtml':
      return parseMhtmlSnapshot(input);
    case 'webarchive':
      return parseWebArchive(input);
  }
}
