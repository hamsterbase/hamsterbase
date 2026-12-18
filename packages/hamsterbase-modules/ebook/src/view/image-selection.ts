import type { BookImageSelection, MemoryBudgets } from '../types.js';
import { limit } from '../core/common.js';
import { hostRect } from './frame.js';
import type { Section } from './section.js';

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Keep the clicked SVG independent of the live frame and its short-lived URLs.
// An image inside the SVG may be evicted before the host requests the Blob.
function svgSource(svg: SVGSVGElement, section: Section, maxBytes: number) {
  const doc = svg.ownerDocument.implementation.createDocument(null, '');
  const copy = doc.importNode(svg, true);
  const embedded = new Map<SVGImageElement, Blob>();
  for (const image of copy.querySelectorAll('image')) {
    image.removeAttribute('href');
    const resource = section.resources.get(image.dataset.hbRes!);
    if (resource?.blob.type.startsWith('image/'))
      embedded.set(image, resource.blob);
  }
  // Fixed-page styles can also refer to section-local background URLs.
  for (const el of [copy, ...copy.querySelectorAll('[style]')])
    if (el.getAttribute('style')?.includes('blob:'))
      el.removeAttribute('style');

  async function encode() {
    let bytes = 0;
    const sources = new Map<Blob, string>();
    for (const [image, blob] of embedded) {
      bytes += 4 * Math.ceil(blob.size / 3);
      limit(bytes <= maxBytes, '内联 SVG 图片超过预算');
      const src = sources.get(blob) ?? (await dataUrl(blob));
      sources.set(blob, src);
      image.setAttribute('href', src);
    }
    const blob = new Blob([new XMLSerializer().serializeToString(copy)], {
      type: 'image/svg+xml',
    });
    limit(blob.size <= maxBytes, '内联 SVG 图片超过预算');
    return blob;
  }
  let result: Promise<Blob> | undefined;
  return () =>
    (result ??= encode().finally(() => {
      // Keep only the resulting Blob, not the base64 copies or the originals.
      embedded.clear();
      copy.replaceChildren();
    }));
}

function label(image: Element) {
  return (
    image.getAttribute('alt') ||
    image.getAttribute('aria-label') ||
    image.getAttribute('title') ||
    image.querySelector(':scope > title')?.textContent?.trim() ||
    ''
  );
}

export function readImage(
  frame: HTMLIFrameElement,
  target: Element,
  section: Section,
  budgets: Required<MemoryBudgets>
): BookImageSelection | undefined {
  const image = target.closest('img, image, svg');
  if (!image) return;
  const bounds = image.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const rect = hostRect(frame, bounds);
  if (image.localName === 'svg') {
    const svg = image as SVGSVGElement;
    const dimension = (key: 'width' | 'height') => {
      const value = svg.getAttribute(key);
      const declared = value && !value.endsWith('%') && svg[key].baseVal.value;
      return declared || svg.viewBox.baseVal[key] || bounds[key];
    };
    const width = dimension('width');
    const height = dimension('height');
    if (
      !(width > 0 && height > 0 && width * height <= budgets.resourceMaxPixels)
    )
      return;
    return {
      alt: label(svg),
      width,
      height,
      rect,
      getBlob: svgSource(svg, section, budgets.resourceMaxBytes),
    };
  }
  const resource = section.resources.get(image.getAttribute('data-hb-res')!);
  if (!resource?.blob.type.startsWith('image/')) return;
  const { blob, width, height } = resource;
  const svg = image.closest('svg');
  return {
    alt: label(image) || (svg ? label(svg) : ''),
    width: width ?? bounds.width,
    height: height ?? bounds.height,
    rect,
    getBlob: () => Promise.resolve(blob),
  };
}
