import type {
  Book,
  Locator,
  MemoryBudgets,
  PdfLayoutOptions,
  ReaderStyleOptions,
  ReadingMode,
  Rendition,
  TextLayer,
} from '../types.js';
import { EbookError } from '../core/common.js';
import type { IndexedShard } from '../core/adapter.js';
import { prepareFixedImages } from '../media-style.js';
import { prepareParagraphs } from './typography.js';
import { prepareChinese } from './chinese.js';
import { prepareLongText } from './flow-preview.js';
import { pdfGeometry } from './pdf-layout.js';
import { pdfTiles } from './pdf-tiles.js';
import {
  flowTranslations,
  pdfTranslations,
  type Translations,
} from './translations.js';
import { appendPdfText } from './pdf-text.js';

export interface Section {
  el: HTMLElement;
  resources: Map<
    string,
    { url: string; blob: Blob; width?: number; height?: number }
  >;
  bytes: number;
  tiles?: ReturnType<typeof pdfTiles>;
  translationIds?: Set<string>;
  textLayer?: TextLayer;
  textRoot?: HTMLElement;
  pdfPage?: HTMLElement;
  mediaPage?: boolean;
  visibleFrom?: Locator;
  /** UTF-16 length removed from the start of a paginated section. */
  textStart?: number;
  visibleUntil?: Locator;
  fit?(layout: SectionLayout): void;
}

interface SectionLayout {
  mode: ReadingMode;
  zoom: number;
  width: number;
  height: number;
  doublePage: boolean;
  pdfLayout: PdfLayoutOptions;
  style: ReaderStyleOptions;
}
interface SectionOptions extends SectionLayout {
  book: Book;
  translations?: Translations;
  port: HTMLElement;
  budgets: Required<MemoryBudgets>;
  signal: AbortSignal;
  mountedBytes(): number;
}
export function releaseSection(s: Section) {
  s.tiles?.dispose();
  s.el.remove();
  for (const image of s.el.querySelectorAll('img[src]'))
    image.removeAttribute('src');
  for (const { url } of s.resources.values()) URL.revokeObjectURL(url);
  s.resources.clear();
}
export function applyReaderStyle(
  el: HTMLElement,
  style: ReaderStyleOptions,
  rendition: Rendition
) {
  const s = el.style;
  s.fontFamily = style.fontFamily || '';
  s.fontSize = style.fontSize || '';
  s.color = style.color || '';
  s.background = style.background || '';
  s.lineHeight = String(style.lineHeight ?? '');
  s.letterSpacing = style.letterSpacing || '';
  s.padding = style.padding || '';
  s.textAlign = style.textAlign || '';
  s.setProperty('--prose-align', style.textAlign || '');
  s.setProperty('--paragraph-spacing', style.paragraphSpacing || '');
  const indent = style.paragraphIndent ?? 'auto';
  el.toggleAttribute('data-custom-indent', indent !== 'auto');
  s.setProperty('--paragraph-indent', indent === 'auto' ? '2em' : indent);
  s.writingMode =
    style.writingMode && style.writingMode !== 'auto'
      ? style.writingMode
      : rendition.writingMode;
  s.direction = rendition.pageProgression;
}
function pdfRect(
  el: HTMLElement,
  b: { x: number; y: number; width: number; height: number }
) {
  Object.assign(el.style, {
    left: b.x * 100 + '%',
    top: b.y * 100 + '%',
    width: b.width * 100 + '%',
    height: b.height * 100 + '%',
  });
}
export async function loadSection(
  info: IndexedShard,
  options: SectionOptions
): Promise<Section> {
  const { book, port, budgets, signal } = options;
  const doc = port.ownerDocument;
  const content = await book.readShard(info.id, signal),
    el = doc.createElement('article'),
    section: Section = { el, resources: new Map(), bytes: 0 };
  el.dataset.shard = info.id;
  async function url(id: string) {
    const cached = section.resources.get(id);
    if (cached) return cached.url;
    const r = await book.readResource(id, signal);
    const cost = r.width && r.height ? r.width * r.height * 4 : r.bytes.length;
    if (
      options.mountedBytes() + section.bytes + cost >
      budgets.viewDecodedImageBytes
    )
      throw new EbookError('budget-exceeded', '视图图片超过预算');
    section.bytes += cost;
    const data =
      r.bytes.buffer instanceof ArrayBuffer
        ? new Uint8Array(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength)
        : r.bytes.slice();
    const blob = new Blob([data], { type: r.mediaType });
    const u = URL.createObjectURL(blob);
    section.resources.set(id, {
      url: u,
      blob,
      width: r.width,
      height: r.height,
    });
    return u;
  }
  try {
    if (content.kind === 'flow' || content.kind === 'fixed-html') {
      const fixed = content.kind === 'fixed-html';
      el.className = fixed ? 'fixed' : 'flow';
      if (!fixed) {
        const translate =
          options.translations && info.start.kind !== 'page'
            ? flowTranslations(el, info.start, options.translations)
            : undefined;
        section.fit = ({ style }) => {
          applyReaderStyle(el, style, book.index.rendition);
          section.translationIds = translate?.();
        };
      }
      let body = el;
      if (fixed) {
        body = doc.createElement('div');
        body.dataset.fixedHtml = '';
        body.style.cssText = 'position:relative;transform-origin:0 0';
        el.append(body);
      }
      body.innerHTML = content.html;
      if (!content.html && content.diagnostics.length)
        body.textContent = content.diagnostics[0].message;
      if (content.kind === 'flow') {
        const { metadata, chapters } = book.index;
        const language = content.lang || metadata.language;
        if (language) el.lang = language;
        if (content.dir) el.dir = content.dir;
        prepareParagraphs(el, info, chapters);
        prepareLongText(el);
        const script = options.style.chineseScript;
        if (script && script !== 'original')
          (await prepareChinese([el], book, script, signal))();
      }
      for (const ref of content.resources) {
        try {
          await url(ref.id);
        } catch (e) {
          if (signal.aborted) throw e;
        }
      }
      for (const img of body.querySelectorAll<HTMLElement>('[data-hb-res]')) {
        const resource = section.resources.get(img.dataset.hbRes!);
        if (!resource) continue;
        const { width, height, url } = resource;
        if (!fixed && width && height && img.localName === 'img') {
          img.setAttribute('width', img.dataset.hbW || String(width));
          img.setAttribute('height', img.dataset.hbH || String(height));
        }
        img.setAttribute(img.localName === 'image' ? 'href' : 'src', url);
      }
      if (content.kind === 'flow') {
        const hasMedia =
          content.resources.length > 0 ||
          /<(?:img|svg)\b/i.test(content.html);
        if (hasMedia) {
          const media = body.querySelectorAll('img,svg');
          if (media.length === 1) {
            const w = doc.createTreeWalker(body, 4);
            let hasText = false,
              tn: Text | null;
            while ((tn = w.nextNode() as Text | null)) {
              if (tn.data.trim()) {
                hasText = true;
                break;
              }
            }
            section.mediaPage = !hasText;
            if (section.mediaPage) el.dataset.mediaPage = '';
          } else section.mediaPage = false;
        } else section.mediaPage = false;
      }
      if (content.kind === 'fixed-html') {
        const replace = (v: string) =>
          v.replace(
            /hb-res:\/\/([^")]+)/g,
            (_, id: string) =>
              section.resources.get(decodeURIComponent(id))?.url || ''
          );
        const shadow = body.attachShadow({ mode: 'open', clonable: true }),
          inner = doc.createElement('div');
        while (body.firstChild) inner.append(body.firstChild);
        for (const n of inner.querySelectorAll<HTMLElement>('[style]'))
          n.style.cssText = replace(n.style.cssText);
        const sheet = doc.createElement('style');
        sheet.textContent =
          replace(content.css) +
          '\n:host-context([data-touch-selection]) *{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}';
        shadow.append(sheet, inner);
        prepareFixedImages(inner);
        section.textRoot = inner;
        Object.assign(body.style, {
          width: content.viewport.width + 'px',
          height: content.viewport.height + 'px',
        });
        section.fit = (layout) => {
          const { scale, width, height } = pdfGeometry(
            1,
            content.viewport,
            {
              width: layout.width / (layout.doublePage ? 2 : 1),
              height: layout.height,
            },
            {},
            layout.mode,
            layout.zoom
          );
          body.style.transform = 'scale(' + scale + ')';
          el.style.width = width + 'px';
          el.style.height = height + 'px';
        };
      }
    } else {
      el.className = 'fixed';
      const isPdf = book.format === 'pdf' && info.start.kind === 'page';
      const number = info.start.kind === 'page' ? info.start.page : 1;
      let translate: ReturnType<typeof pdfTranslations> | undefined;
      section.fit = (layout) => {
        const paired = isPdf && options.translations?.mode === 'bilingual';
        const geometry = pdfGeometry(
          number,
          content,
          {
            width: layout.width / (layout.doublePage || paired ? 2 : 1),
            height: layout.height,
          },
          isPdf ? layout.pdfLayout : {},
          layout.mode,
          layout.zoom
        );
        el.style.width = geometry.clipWidth * (paired ? 2 : 1) + 'px';
        el.style.height = geometry.clipHeight + 'px';
        section.tiles?.fit(geometry);
        const panel = translate?.();
        if (panel) applyReaderStyle(panel, layout.style, book.index.rendition);
        if (section.pdfPage) {
          section.pdfPage.style.visibility =
            options.translations?.mode === 'translated' &&
            section.textLayer?.runs.length
              ? 'hidden'
              : '';
          section.pdfPage.parentElement!.style.width =
            geometry.clipWidth + 'px';
        }
      };
      if (content.image) {
        const img = doc.createElement('img');
        img.dataset.hbRes = content.image.id;
        img.alt = content.image.alt ?? '';
        img.src = await url(content.image.id);
        img.style.cssText = 'width:100%;height:100%;object-fit:contain';
        el.append(img);
      } else {
        const page = doc.createElement('div');
        page.dataset.pdfPage = String(number);
        Object.assign(page.style, {
          position: 'absolute',
          width: content.width + 'px',
          height: content.height + 'px',
          transformOrigin: '0 0',
        });
        const clip = doc.createElement('div');
        clip.dataset.pdfClip = '';
        clip.style.cssText =
          'position:absolute;inset:0 auto 0 0;overflow:hidden';
        clip.append(page);
        el.append(clip);
        section.pdfPage = page;
        section.tiles = pdfTiles(
          book,
          info.id,
          page,
          port,
          content,
          budgets,
          (n) => {
            section.bytes += n;
          }
        );
        if (content.hasText) {
          section.textLayer = await book.readTextLayer(info.id, signal);
          appendPdfText(page, section.textLayer, content.width, content.height);
        }
        if (options.translations)
          translate = pdfTranslations(
            el,
            number,
            section.textLayer,
            options.translations
          );
        for (const link of content.links || []) {
          const a = doc.createElement('a');
          a.dataset.link = JSON.stringify(link.target);
          a.tabIndex = 0;
          pdfRect(a, link.rect);
          page.append(a);
        }
      }
    }
    section.fit?.(options);
    return section;
  } catch (e) {
    releaseSection(section);
    throw e;
  }
}
