import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOCALE_OPTIONS,
  LOCALE_SEO,
  SITE_ORIGIN,
  formatMessage,
  urlForLocale,
} from '../src/i18n/messages.ts';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(scriptDir, '..');
const distDir = path.join(packageRoot, 'dist');

const FAQ_IDS = ['upload', 'formats', 'markdown', 'export', 'quality', 'account', 'hamsterbase'];

const LOCALES = ['en-US', 'zh-CN', 'ja-JP', 'de-DE'];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function serializeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function buildHreflangLinks() {
  const lines = LOCALES.map((locale) => {
    const { hreflang } = LOCALE_SEO[locale];
    return `    <link rel="alternate" hreflang="${hreflang}" href="${urlForLocale(locale)}" />`;
  });
  lines.push(`    <link rel="alternate" hreflang="x-default" href="${urlForLocale('en-US')}" />`);
  return lines.join('\n');
}

function getFaqItems(locale) {
  const params = { entry: formatMessage(locale, 'report.entry') };
  return FAQ_IDS.map((id) => ({
    question: formatMessage(locale, `faq.${id}.q`),
    answer: formatMessage(locale, `faq.${id}.a`, params),
  }));
}

function buildJsonLdScripts(locale) {
  const seo = LOCALE_SEO[locale];
  const canonicalUrl = urlForLocale(locale);
  const webAppSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: formatMessage(locale, 'brand.name'),
    url: canonicalUrl,
    description: formatMessage(locale, 'meta.description'),
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    inLanguage: seo.htmlLang,
    isAccessibleForFree: true,
    image: `${SITE_ORIGIN}/og-image.png`,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    publisher: {
      '@type': 'Organization',
      name: 'HamsterBase',
      url: 'https://hamsterbase.com/',
    },
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: getFaqItems(locale).map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };

  return [
    `    <script id="hast-webapp-jsonld" type="application/ld+json">${serializeJsonLd(webAppSchema)}</script>`,
    `    <script id="hast-faq-jsonld" type="application/ld+json">${serializeJsonLd(faqSchema)}</script>`,
  ].join('\n');
}

function buildStaticFallbackHtml(locale) {
  const brandName = escapeHtml(formatMessage(locale, 'brand.name'));
  const tagline = escapeHtml(formatMessage(locale, 'brand.tagline'));
  const localBadge = escapeHtml(formatMessage(locale, 'brand.localBadge'));
  const emptyTitle = escapeHtml(formatMessage(locale, 'empty.title'));
  const emptyDesc = escapeHtml(formatMessage(locale, 'empty.description'));
  const dropHint = escapeHtml(formatMessage(locale, 'input.dropHint'));
  const faqTitle = escapeHtml(formatMessage(locale, 'faq.title'));
  const ctaText = escapeHtml(formatMessage(locale, 'cta.text'));
  const ctaHighlights = escapeHtml(formatMessage(locale, 'cta.highlights'));
  const ctaLink = escapeHtml(formatMessage(locale, 'cta.link'));

  const localeNav = LOCALE_OPTIONS.map((option) => {
    const href = escapeHtml(LOCALE_SEO[option.value].path);
    const label = escapeHtml(option.label);
    return `<a href="${href}">${label}</a>`;
  }).join(' · ');

  const faqHtml = getFaqItems(locale)
    .map(
      (item) =>
        `<details class="hast-faq-item"><summary><h3 class="hast-faq-question">${escapeHtml(item.question)}</h3></summary><p class="hast-faq-answer">${escapeHtml(item.answer)}</p></details>`,
    )
    .join('');

  return [
    '<div class="hast-shell">',
    '<header class="hast-header">',
    `<div class="hast-brand"><div><h1 class="hast-brand-title">${brandName}</h1><div class="hast-brand-sub">${tagline}</div></div><span class="hast-local-pill">${localBadge}</span></div>`,
    `<nav class="hast-header-actions" aria-label="Language">${localeNav}</nav>`,
    '</header>',
    '<main class="hast-info">',
    '<div class="hast-info-inner">',
    `<section class="hast-info-section"><h2 class="hast-info-heading">${emptyTitle}</h2><p>${emptyDesc}</p><p>${dropHint}</p></section>`,
    `<section id="faq" class="hast-info-section"><h2 class="hast-info-heading">${faqTitle}</h2><div class="hast-faq-list">${faqHtml}</div></section>`,
    `<p><a href="${ctaLink}">${ctaText}</a> — ${ctaHighlights}</p>`,
    '</div>',
    '</main>',
    '</div>',
  ].join('');
}

function renderLocaleHtml(template, locale) {
  const seo = LOCALE_SEO[locale];
  const title = escapeHtml(formatMessage(locale, 'meta.title'));
  const description = escapeHtml(formatMessage(locale, 'meta.description'));
  const canonicalUrl = urlForLocale(locale);
  const hreflangs = buildHreflangLinks();
  const jsonLd = buildJsonLdScripts(locale);
  const staticRoot = buildStaticFallbackHtml(locale);

  return template
    .replace(/<html lang="[^"]*">/, `<html lang="${seo.htmlLang}">`)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
      `<meta name="description" content="${description}" />`,
    )
    .replace(
      /<link rel="canonical" href="[^"]*"\s*\/>/,
      `<link rel="canonical" href="${canonicalUrl}" />\n${hreflangs}`,
    )
    .replace(
      /<meta property="og:url" content="[^"]*"\s*\/>/,
      `<meta property="og:url" content="${canonicalUrl}" />`,
    )
    .replace(
      /<meta property="og:locale" content="[^"]*"\s*\/>/,
      `<meta property="og:locale" content="${seo.ogLocale}" />`,
    )
    .replace(
      /<meta property="og:title" content="[^"]*"\s*\/>/,
      `<meta property="og:title" content="${title}" />`,
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/,
      `<meta property="og:description" content="${description}" />`,
    )
    .replace(
      /<meta name="twitter:title" content="[^"]*"\s*\/>/,
      `<meta name="twitter:title" content="${title}" />`,
    )
    .replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/>/,
      `<meta name="twitter:description" content="${description}" />`,
    )
    .replace('</head>', `${jsonLd}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${staticRoot}</div>`);
}

function buildSitemapXml() {
  const lastmod = new Date().toISOString().slice(0, 10);
  const alternateTags = [
    ...LOCALES.map(
      (locale) =>
        `    <xhtml:link rel="alternate" hreflang="${LOCALE_SEO[locale].hreflang}" href="${urlForLocale(locale)}" />`,
    ),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${urlForLocale('en-US')}" />`,
  ].join('\n');

  const urls = LOCALES.map((locale) =>
    [
      '  <url>',
      `    <loc>${urlForLocale(locale)}</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
      alternateTags,
      '  </url>',
    ].join('\n'),
  ).join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    urls,
    '</urlset>',
    '',
  ].join('\n');
}

function buildRobotsTxt() {
  // /examples/ 依靠页面内 meta robots 与 Nginx X-Robots-Tag: noindex, nofollow 排除索引，
  // 因此不在 robots.txt 中 Disallow，以便搜索引擎能够读取到 noindex 指令。
  return ['User-agent: *', 'Allow: /', '', `Sitemap: ${SITE_ORIGIN}/sitemap.xml`, ''].join('\n');
}

const templatePath = path.join(distDir, 'index.html');
const template = readFileSync(templatePath, 'utf8');

for (const locale of LOCALES) {
  const relPath = LOCALE_SEO[locale].path.replace(/^\/+|\/+$/g, '');
  const targetDir = relPath ? path.join(distDir, relPath) : distDir;
  mkdirSync(targetDir, { recursive: true });
  const outputPath = path.join(targetDir, 'index.html');
  writeFileSync(outputPath, renderLocaleHtml(template, locale), 'utf8');
}

writeFileSync(path.join(distDir, 'robots.txt'), buildRobotsTxt(), 'utf8');
writeFileSync(path.join(distDir, 'sitemap.xml'), buildSitemapXml(), 'utf8');

console.log(
  `Prerendered ${LOCALES.length} locale pages, robots.txt, and sitemap.xml into ${distDir}`,
);
