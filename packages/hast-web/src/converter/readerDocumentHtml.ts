import hastStyle from '@hamsterbase-modules/hast/style.css?inline';
import themeStyle from '@/base/styles/theme.css?inline';
import readerStyle from '@/base/webpage-reader/readerDocument.css?inline';

export type PaperTheme = 'paper' | 'quiet' | 'sepia' | 'green' | 'night';

export interface ReaderHtmlOptions {
  readonly bodyHtml: string;
  readonly lang?: string;
  readonly paperTheme: PaperTheme;
  readonly maxWidthPx: number;
  readonly creditText?: string;
}

const exportExtraStyle = `
.hast-export-credit {
  max-width: var(--hb-reader-max-width);
  margin: 40px auto 0;
  padding-top: 16px;
  border-top: 1px solid var(--hb-line);
  color: var(--hb-faint);
  font-size: 12px;
  line-height: 1.5;
  text-align: right;
}

@media print {
  @page {
    margin: 18mm 16mm;
  }
  body {
    padding: 0 !important;
  }
  pre,
  blockquote,
  figure,
  table,
  img {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  h1,
  h2,
  h3,
  h4 {
    break-after: avoid;
    page-break-after: avoid;
  }
}
`;

export function resolveRootTheme(paperTheme: PaperTheme): 'light' | 'dark' {
  return paperTheme === 'night' ? 'dark' : 'light';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getCombinedReaderCss(): string {
  // readerDocument.css 顶部含相对 @import，静态内联时已显式前置 themeStyle，去掉相对 @import 以免在 iframe/SVG 中失效。
  const cleanedReaderStyle = readerStyle.replace(/^@import\s+['"][^'"]+['"];?\s*/m, '');
  return `${themeStyle}\n${hastStyle}\n${cleanedReaderStyle}\n${exportExtraStyle}`;
}

export function buildReaderDocumentHtml(options: ReaderHtmlOptions): string {
  const theme = resolveRootTheme(options.paperTheme);
  const inlineVars = [
    '--hb-reader-font-size:16px',
    '--hb-reader-line-height:1.75',
    `--hb-reader-max-width:${options.maxWidthPx}px`,
    '--hb-reader-padding-inline:32px',
  ].join(';');
  const creditHtml = options.creditText
    ? `<footer class="hast-export-credit">${escapeHtml(options.creditText)}</footer>`
    : '';

  return [
    `<!doctype html><html lang="${escapeHtml(options.lang ?? '')}" data-theme="${theme}" data-reader-theme="${options.paperTheme}" data-hb-translate-mode="off" style="${inlineVars}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style>${getCombinedReaderCss()}</style>`,
    `</head><body>${options.bodyHtml}${creditHtml}</body></html>`,
  ].join('');
}
