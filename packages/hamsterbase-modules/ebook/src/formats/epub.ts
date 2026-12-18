import type { Adapter, Unit } from '../core/adapter.js';
import type {
  BookHref,
  BookMetadata,
  Chapter,
  Rendition,
  TocNode,
} from '../types.js';
import {
  check,
  EbookError,
  flow,
  meta,
  MiB,
  requireData,
  utf8,
} from '../core/common.js';
import { hrefPath, Zip } from '../container/zip.js';
import { label, nodes, xml, Lexer, type Xml } from '../markup/xml.js';
import { markupParts } from '../markup/content.js';
import { imageInfo } from './image.js';

function navigation(root: Xml, base: string, ncx: boolean): TocNode[] {
  let sequence = 0;
  function list(parent: Xml): TocNode[] {
    const out: TocNode[] = [];
    for (const item of parent.children.filter(
      (n) => n.name === (ncx ? 'navpoint' : 'li')
    )) {
      const link = ncx
        ? item.children.find((n) => n.name === 'content')
        : item.children.find((n) => n.name === 'a');
      const children = list(
        ncx
          ? item
          : item.children.find((n) => n.name === 'ol') || {
              ...item,
              children: [],
            }
      );
      const target =
        link &&
        hrefPath(base, ncx ? link.attrs.src || '' : link.attrs.href || '');
      const title = label(
        ncx
          ? item.children.find((n) => n.name === 'navlabel')
          : link || item.children.find((n) => n.name === 'span')
      );
      if (target || children.length)
        out.push({
          id: 'nav-' + sequence++,
          label: title,
          target: target || children[0].target,
          children,
        });
    }
    return out;
  }
  return list(root);
}
export async function openEpub(
  zip: Zip,
  fileName: string,
  signal?: AbortSignal
): Promise<Adapter> {
  const readXml = async (name: string, s?: AbortSignal) =>
    xml(utf8.decode(await zip.bytes(name, 4 * MiB, s)));
  const container = await readXml('META-INF/container.xml', signal);
  const opf = nodes(container, 'rootfile')[0]?.attrs['full-path'];
  requireData(opf, 'EPUB 缺少包描述');
  const tree = await readXml(opf, signal),
    metadata = nodes(tree, 'metadata')[0] || tree,
    values = (name: string) => nodes(metadata, name).map(label).filter(Boolean);
  const metas = nodes(metadata, 'meta'),
    property = (name: string) =>
      label(metas.find((n) => n.attrs.property === name));
  const items =
    nodes(tree, 'manifest')[0]
      ?.children.filter((n) => n.name === 'item')
      .map((n) => ({
        id: n.attrs.id,
        path: hrefPath(opf, n.attrs.href)?.href || '',
        type: n.attrs['media-type'] || '',
        properties: (n.attrs.properties || '').split(/\s+/),
      })) || [];
  const byId = new Map(items.map((i) => [i.id, i])),
    paths = new Map(items.map((i) => [i.path, i]));
  const coverId = metas.find((n) => n.attrs.name === 'cover')?.attrs.content;
  const cover =
    items.find((i) => i.properties.includes('cover-image')) ||
    byId.get(coverId || '');
  const ids = nodes(metadata, 'identifier'),
    unique = nodes(tree, 'package')[0]?.attrs['unique-identifier'];
  const bookId = label(ids.find((i) => i.attrs.id === unique) || ids[0]);
  const encryption = new Map<string, string>();
  if (zip.entries.has('META-INF/encryption.xml')) {
    for (const e of nodes(
      await readXml('META-INF/encryption.xml', signal),
      'encrypteddata'
    )) {
      const alg = nodes(e, 'encryptionmethod')[0]?.attrs.algorithm,
        uri = nodes(e, 'cipherreference')[0]?.attrs.uri;
      if (
        !uri ||
        ![
          'http://www.idpf.org/2008/embedding',
          'http://ns.adobe.com/pdf/enc#RC',
        ].includes(alg)
      )
        throw new EbookError('drm', 'EPUB 正文已加密');
      encryption.set(hrefPath('', uri)?.href || uri, alg);
    }
  }
  let bookMeta: BookMetadata = {
    ...meta(values('title')[0] || fileName),
    authors: values('creator'),
    subjects: values('subject'),
    identifiers: ids.map((n) => ({
      value: label(n),
      scheme: n.attrs['opf:scheme'],
    })),
    language: values('language')[0],
    publisher: values('publisher')[0],
    publishedAt: values('date')[0],
    description: values('description')[0],
    cover: cover?.path,
  };
  const spine = nodes(tree, 'spine')[0];
  requireData(spine, 'EPUB 缺少阅读顺序');
  const spread = property('rendition:spread'),
    mode =
      property('primary-writing-mode') ||
      metas.find((n) => n.attrs.name === 'primary-writing-mode')?.attrs
        .content ||
      '';
  const rendition: Rendition = {
    ...flow,
    layout:
      property('rendition:layout') === 'pre-paginated' ? 'fixed' : 'reflowable',
    pageProgression:
      spine.attrs['page-progression-direction'] === 'rtl' ? 'rtl' : 'ltr',
    writingMode: mode.includes('vertical-lr')
      ? 'vertical-lr'
      : mode.includes('vertical')
      ? 'vertical-rl'
      : 'horizontal-tb',
    spread:
      spread === 'none' || spread === 'landscape' || spread === 'both'
        ? spread
        : 'auto',
  };
  const units: Unit[] = [];
  for (const ref of spine.children) {
    const item = byId.get(ref.attrs.idref);
    if (!item) continue;
    const props = (ref.attrs.properties || '').split(/\s+/);
    units.push({
      id: 'e' + units.length + '@0',
      start: { kind: 'entry', href: item.path, offset: 0 },
      size: zip.entries.get(item.path)?.size || 0,
      linear: ref.attrs.linear !== 'no',
      fixed:
        props.includes('rendition:layout-pre-paginated') ||
        (rendition.layout === 'fixed' &&
          !props.includes('rendition:layout-reflowable')),
      spread: props.includes('page-spread-left')
        ? 'left'
        : props.includes('page-spread-right')
        ? 'right'
        : undefined,
    });
  }
  requireData(units.length, 'EPUB 阅读顺序为空');
  let toc: TocNode[] = [],
    printedPages: { label: string; target: BookHref }[] = [];
  const nav = items.find((i) => i.properties.includes('nav')),
    ncx =
      byId.get(spine.attrs.toc) ||
      items.find((i) => i.type === 'application/x-dtbncx+xml');
  if (nav || ncx) {
    const item = (nav || ncx)!;
    if (zip.entries.has(item.path)) {
      const doc = await readXml(item.path, signal);
      if (nav) {
        const navs = nodes(doc, 'nav'),
          navType = (n: Xml, t: string) =>
            (n.attrs['epub:type'] || '').split(/\s+/).includes(t);
        const main = navs.find((n) => navType(n, 'toc')) || navs[0],
          ol = main && nodes(main, 'ol')[0];
        if (ol) toc = navigation(ol, item.path, false);
        const pages = navs.find((n) => navType(n, 'page-list'));
        if (pages)
          for (const a of nodes(pages, 'a')) {
            const target = hrefPath(item.path, a.attrs.href || '');
            if (target) printedPages.push({ label: label(a), target });
          }
      } else {
        const main = nodes(doc, 'navmap')[0];
        if (main) toc = navigation(main, item.path, true);
        for (const pt of nodes(doc, 'pagetarget')) {
          const target = hrefPath(
            item.path,
            nodes(pt, 'content')[0]?.attrs.src || ''
          );
          if (target)
            printedPages.push({
              label: label(nodes(pt, 'navlabel')[0]),
              target,
            });
        }
      }
    }
  }
  const series =
    property('belongs-to-collection') ||
    metas.find((n) => n.attrs.name === 'calibre:series')?.attrs.content;
  if (series) {
    const raw =
      property('group-position') ||
      metas.find((n) => n.attrs.name === 'calibre:series_index')?.attrs.content;
    bookMeta = {
      ...bookMeta,
      series: {
        name: series,
        position: raw && Number.isFinite(Number(raw)) ? Number(raw) : undefined,
      },
    };
  }
  if (!bookMeta.cover && units[0].start.kind === 'entry') {
    const path = units[0].start.href;
    let candidate = paths.get(path)?.type.startsWith('image/')
      ? path
      : undefined;
    if (!candidate && zip.entries.has(path)) {
      const lex = new Lexer(),
        dec = new TextDecoder();
      let inspected = 0;
      try {
        peek: for await (const chunk of zip.stream(path, signal)) {
          for (const t of lex.write(dec.decode(chunk, { stream: true }))) {
            if (
              t.kind === 'start' &&
              (t.name === 'img' || t.name === 'image')
            ) {
              candidate = hrefPath(
                path,
                t.attrs.src || t.attrs.href || t.attrs['xlink:href'] || ''
              )?.href;
              break peek;
            }
          }
          if ((inspected += chunk.length) >= 65536) break;
        }
      } catch (e) {
        if (
          !(e instanceof EbookError) ||
          (e.code !== 'corrupted' && e.code !== 'budget-exceeded')
        )
          throw e;
      }
    }
    if (candidate && paths.get(candidate)?.type.startsWith('image/'))
      bookMeta = { ...bookMeta, cover: candidate };
  }
  const chapters: Chapter[] = [];
  function flatten(list: readonly TocNode[], depth: number) {
    for (const n of list) {
      chapters.push({ title: n.label, depth, start: n.target });
      flatten(n.children, depth + 1);
    }
  }
  flatten(toc, 1);
  if (!chapters.length)
    for (const u of units)
      if (u.start.kind === 'entry')
        chapters.push({
          title: u.start.href.split('/').pop()!,
          depth: 1,
          start: { kind: 'entry', href: u.start.href },
        });
  const resource = (path: string) => {
    const item = paths.get(path);
    if (item && zip.entries.has(path))
      return { id: path, mediaType: item.type };
  };
  async function readResource(path: string, s?: AbortSignal) {
    const ref = resource(path);
    requireData(ref, '书内资源不存在');
    const data = await zip.bytes(path, zip.reader.budgets.resourceMaxBytes, s),
      alg = encryption.get(path);
    if (alg) {
      const idpf = alg.includes('idpf'),
        compact = bookId.replace(/^urn:uuid:/i, '').replace(/-/g, '');
      const key = idpf
        ? new Uint8Array(
            await crypto.subtle.digest(
              'SHA-1',
              new TextEncoder().encode(bookId.replace(/\s/g, ''))
            )
          )
        : new Uint8Array(
            (compact.match(/../g) || []).map((n) => parseInt(n, 16))
          );
      requireData(key.length, 'EPUB 字体混淆缺少标识符');
      for (let i = 0; i < Math.min(data.length, idpf ? 1040 : 1024); i++)
        data[i] ^= key[i % key.length];
    }
    return imageInfo(data, ref.mediaType, zip.reader.budgets.resourceMaxPixels);
  }
  return {
    format: 'epub',
    metadata: bookMeta,
    rendition,
    toc,
    chapters,
    printedPages,
    units,
    resource: readResource,
    async *parts(unit, s) {
      check(s);
      const start = unit.start;
      requireData(start.kind === 'entry', 'EPUB 分片无效');
      const base = start.href,
        item = paths.get(base)!,
        end = { ...start, offset: unit.size };
      let input = zip.stream(base, s),
        fixed;
      if (unit.fixed) {
        if (item.type.startsWith('image/')) {
          const image = await readResource(base, s);
          yield {
            start,
            end,
            content: {
              kind: 'fixed-page',
              width: image.width || 800,
              height: image.height || 1000,
              hasText: false,
              image: { id: base, mediaType: image.mediaType },
            },
            text: { blocks: [] },
          };
          return;
        }
        const raw = await zip.bytes(base, 4 * MiB, s),
          doc = xml(utf8.decode(raw));
        const viewport =
          nodes(doc, 'meta').find((n) => n.attrs.name === 'viewport')?.attrs
            .content || '';
        const width = Number(/width\s*=\s*(\d+)/i.exec(viewport)?.[1]) || 800,
          height = Number(/height\s*=\s*(\d+)/i.exec(viewport)?.[1]) || 1000;
        const styles = nodes(doc, 'style').map((n) => ({ css: n.value, base }));
        for (const n of nodes(doc, 'link')) {
          const path = hrefPath(base, n.attrs.href || '')?.href;
          if (path && n.attrs.rel === 'stylesheet' && zip.entries.has(path))
            styles.push({
              css: utf8.decode(await zip.bytes(path, MiB, s)),
              base: path,
            });
        }
        const imgs = [...nodes(doc, 'img'), ...nodes(doc, 'image')];
        const body = nodes(doc, 'body')[0];
        // Only flatten a plain image or its simple SVG wrapper. Keep links and
        // composite illustrations in the page so each target stays clickable.
        const [svg, otherSvg] = nodes(doc, 'svg');
        if (
          imgs.length === 1 &&
          body &&
          !label(body) &&
          !nodes(body, 'a').length &&
          (!svg ||
            (!otherSvg &&
              svg.children.length === 1 &&
              svg.children[0] === imgs[0]))
        ) {
          const a = imgs[0].attrs,
            target = hrefPath(
              base,
              a.src || a.href || a['xlink:href'] || ''
            )?.href;
          const ref = target && resource(target);
          if (ref) {
            const alt = ({ attrs }: Xml) =>
              attrs.alt || attrs['aria-label'] || attrs.title;
            yield {
              start,
              end,
              content: {
                kind: 'fixed-page',
                width,
                height,
                hasText: false,
                image: { ...ref, alt: alt(imgs[0]) || (svg && alt(svg)) },
              },
              text: { blocks: [] },
            };
            return;
          }
        }
        fixed = { width, height, styles };
        input = (async function* () {
          yield raw;
        })();
      }
      yield* markupParts({
        unit,
        base,
        resource,
        input,
        fixed,
        epubChapters: fixed ? undefined : chapters,
        lang: bookMeta.language,
        signal: s,
      });
    },
  };
}
