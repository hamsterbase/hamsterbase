import type {
  PdfLayoutOptions,
  ReaderSettings,
  ReaderStyleOptions,
} from './types.js';
import { requireData } from './core/common.js';

// Tiles blend inside the scaled page's stacking context. The paper variable
// crosses transparent wrappers such as the clip around the original PDF.
const paperPage = `
  [data-pdf-page] { background-color: var(--hb-image-paper); }
  [data-pdf-tile] { mix-blend-mode: multiply; }
`;

const darkPage = `
  #port { background: var(--hb-image-paper, Canvas); }
  :root {
    color-scheme: dark;
    background: Canvas;
    color: CanvasText;
  }
  @supports (background-color: color-mix(in srgb, Highlight 45%, transparent)) {
    [data-hb-char] span::selection {
      color: transparent;
      background-color: color-mix(in srgb, Highlight 45%, transparent);
    }
  }
  #overlay:not(:empty) { mix-blend-mode: screen; }
  #overlay [data-style=highlight] { opacity: .3; }
  /* Black disappears under screen blending. Lift only dark annotation colors. */
  @supports (color: hsl(from red h s l)) {
    #overlay [data-style=highlight] {
      background-color: hsl(from var(--mark-color, #ffda40) h s max(l, 50));
    }
    #overlay [data-style=underline] {
      border-bottom-color: hsl(from var(--mark-color, #b4811e) h s max(l, 50));
    }
  }
`;

// Scale the distance from white so faint strokes gain contrast while paper
// stays white. In dark mode the tiles are already inverted.
function imageFilter(
  mode: ReaderSettings['imageColorMode'],
  contrast: number,
  target: string
) {
  requireData(
    mode === 'original' || mode === 'paper' || mode === 'dark',
    '未知' + target + '配色模式'
  );
  requireData(
    Number.isFinite(contrast) && contrast >= 1 && contrast <= 3,
    target + '对比度应为 1 到 3 之间的数值'
  );
  const dark = mode === 'dark';
  if (!dark && contrast === 1) return '';
  const boost = contrast > 1 ? `brightness(${contrast}) ` : '';
  return dark
    ? `invert(1) hue-rotate(180deg) ${boost}contrast(.86)`
    : `invert(1) ${boost}invert(1)`;
}

// Fixed EPUBs can layer transparent art over text. Multiply the premultiplied
// channels by paper without filling the alpha channel. In dark mode, reduce
// brightness along transparent edges so thin inverted lines show on light
// pages. Compositing atop the source alpha preserves the original silhouette.
export function prepareFixedImages(content: HTMLElement) {
  const images = content.querySelectorAll('img, svg:not(svg svg)');
  if (!images.length) return;
  for (const image of images) image.setAttribute('part', 'hb-image');
  content.insertAdjacentHTML(
    'afterend',
    `<svg aria-hidden="true" width="0" height="0" style="position:absolute">
      <filter id="hb-image-paper" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feFlood flood-color="var(--hb-image-paper, white)" result="paper"/>
        <feComposite in="SourceGraphic" in2="paper" operator="arithmetic" k1="1"/>
      </filter>
      <filter id="hb-image-edges" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feMorphology in="SourceAlpha" operator="erode" radius="2" result="inside"/>
        <feComposite in="SourceGraphic" in2="inside" operator="in"/>
        <feComposite in2="SourceGraphic" operator="arithmetic" k2=".6" k3=".4"/>
        <feComposite in2="SourceAlpha" operator="atop"/>
      </filter>
    </svg>`
  );
}

export function imageStyle(
  mode: ReaderSettings['imageColorMode'] = 'original',
  contrast = 1
) {
  const filter = imageFilter(mode, contrast, '图片');
  if (!filter && mode !== 'paper') return '';
  const images = 'article img, article svg:not(svg svg)';
  const mixed = 'article.fixed > div::part(hb-image)';
  if (mode === 'paper')
    return `
      article.fixed:has(> img) { background-color: var(--hb-image-paper); }
      ${images} {
        ${filter ? `filter: ${filter};` : ''}
        mix-blend-mode: multiply;
      }
      ${mixed} { filter: ${filter} url(#hb-image-paper); }`;
  if (mode === 'dark')
    return `
      article.fixed > img { background-color: white; }
      ${images} { filter: ${filter}; }
      ${mixed} { filter: ${filter} url(#hb-image-edges); }`;
  return `
    ${images}, ${mixed} { filter: ${filter}; }`;
}

export function pdfStyle(
  display: NonNullable<ReaderSettings['mode']>,
  colorMode: PdfLayoutOptions['colorMode'] = 'original',
  background?: string,
  contrast = 1
): ReaderStyleOptions {
  const dark = colorMode === 'dark';
  // Overlay the seam without moving PDF tiles or selection coordinates.
  const seam = `
    content: "";
    position: absolute;
    pointer-events: none;
    ${
      dark
        ? 'background: currentColor; opacity: .25;'
        : 'background: #1d21182e;'
    }`;
  const dividers = {
    scroll: `
      #pages { padding-block: 12px; }
      article.fixed {
        box-shadow: ${
          dark
            ? '0 0 0 1px color-mix(in srgb, currentColor 18%, transparent)'
            : '0 0 0 1px #1d211818, 0 1px 4px #1d211812'
        };
      }
      article.fixed + article.fixed {
        margin-top: 12px;
      }`,
    single: '',
    double: `
      #pages:has(> article.fixed + article.fixed)::after {
        ${seam}
        grid-column: 2;
        inset-block: 0;
        inset-inline-start: 0;
        width: 1px;
      }`,
  };
  const page = { original: '', paper: paperPage, dark: darkPage };
  const filter = imageFilter(colorMode, contrast, 'PDF');
  const tiles = filter ? `[data-pdf-tile] { filter: ${filter}; }` : '';
  return {
    background: colorMode === 'original' ? undefined : background,
    // 原色 PDF 不给原页着色，整屏翻页时页外仍要保留纸张色。
    turnBackground: background,
    cssText: page[colorMode] + tiles + dividers[display],
  };
}
