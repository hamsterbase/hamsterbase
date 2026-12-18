import path from 'node:path';
import { defineConfig, presetWind3 } from 'unocss';

const repoModulesPattern = new RegExp(
  `^${path
    .resolve(import.meta.dirname, '../../modules')
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\\\/]`,
);

const rgbColorTokens: Record<string, string> = {
  accent: '--hb-accent-rgb',
  danger: '--hb-danger-rgb',
  success: '--hb-success-rgb',
  soft: '--hb-soft-rgb',
  canvas: '--hb-canvas-rgb',
  surface: '--hb-surface-rgb',
  ink: '--hb-ink-rgb',
  muted: '--hb-muted-rgb',
};

const customFontSizes: Record<string, string> = {
  heading: '26px',
  title: '18px',
  'ui-body': '13px',
  label: '12px',
  detail: '11px',
  badge: '10px',
};

function rgbaToken(name: string, alpha: string): string | undefined {
  const rgbVar = rgbColorTokens[name];
  if (!rgbVar) return undefined;
  const numeric = Number(alpha);
  if (!Number.isFinite(numeric)) return undefined;
  return `rgba(var(${rgbVar}), ${numeric / 100})`;
}

export default defineConfig({
  presets: [
    presetWind3({
      preflight: 'on-demand',
    }),
  ],
  content: {
    pipeline: {
      include: [/\.(tsx|ts|html)($|\?)/],
      exclude: [
        /node_modules/,
        /packages\/ui/,
        /packages\/hamsterbase-vendor/,
        /packages\/hamsterbase-modules/,
        repoModulesPattern,
      ],
    },
  },
  safelist: ['mb-3'],
  theme: {
    colors: {
      'accent-hover': 'var(--hb-accent-hover)',
      'selection-active': 'var(--hb-selection-active)',
      control: 'var(--hb-control)',
      'control-hover': 'var(--hb-control-hover)',
      input: 'var(--hb-input)',
      'input-line': 'var(--hb-input-line)',
      separator: 'var(--hb-separator)',
      accent: 'var(--hb-accent)',
      'accent-soft': 'var(--hb-accent-soft)',
      'accent-contrast': 'var(--hb-accent-contrast)',
      canvas: 'var(--hb-canvas)',
      frame: 'var(--hb-frame)',
      surface: 'var(--hb-surface)',
      'surface-alt': 'var(--hb-surface-alt)',
      soft: 'var(--hb-soft)',
      selected: 'var(--hb-selected)',
      ink: 'var(--hb-ink)',
      body: 'var(--hb-body)',
      muted: 'var(--hb-muted)',
      faint: 'var(--hb-faint)',
      line: 'var(--hb-line)',
      success: 'var(--hb-success)',
      danger: 'var(--hb-danger)',
      'danger-contrast': 'var(--hb-danger-contrast)',
      overlay: 'var(--hb-overlay)',
      'snapshot-canvas': 'var(--hb-snapshot-canvas)',
    },
    fontFamily: {
      ui: 'var(--hb-font-ui)',
      editorial: 'var(--hb-font-ui)',
      metadata: 'var(--hb-font-mono)',
      menu: "'Inter Variable', 'SF Pro Display', var(--hb-font-ui)",
    },
    borderRadius: {
      sm: '0.25rem',
    },
  },
  rules: [
    // 仅设置字号而不覆盖继承的 line-height，与原主题变量行为完全一致。
    [
      /^text-(heading|title|ui-body|label|detail|badge)$/,
      ([, key]) => {
        const size = customFontSizes[key!];
        return size ? { 'font-size': size } : undefined;
      },
    ],
    // 数值字重任意值（如 font-[450] / font-[550]），避免 presetWind3 误判为 font-family。
    [/^font-\[(\d+)\]$/, ([, weight]) => ({ 'font-weight': weight })],
    // 任意行高（如 leading-[18px] / leading-[24px]）排在 presetWind3 内置 leading-5 之后，确保可覆盖 font.Ui 默认行高。
    [/^leading-\[(.+)\]$/, ([, value]) => ({ 'line-height': value })],
    // outline-1 / outline-2 默认补齐 outline-style: solid，与原 Tailwind v4 行为一致。
    [
      /^outline-(\d+)$/,
      ([, width]) => ({ 'outline-style': 'solid', 'outline-width': `${width}px` }),
    ],
    // 兼容基于 CSS 变量与透明度的原子类，输出 Chrome 87 可解析的 rgba(var(--hb-*-rgb), alpha)。
    [
      /^bg-([a-z-]+)\/(\d+)$/,
      ([, name, alpha]) => {
        const value = rgbaToken(name!, alpha!);
        return value ? { 'background-color': value } : undefined;
      },
    ],
    [
      /^decoration-([a-z-]+)\/(\d+)$/,
      ([, name, alpha]) => {
        const value = rgbaToken(name!, alpha!);
        return value ? { 'text-decoration-color': value } : undefined;
      },
    ],
    [
      /^ring-([a-z-]+)\/(\d+)$/,
      ([, name, alpha]) => {
        const value = rgbaToken(name!, alpha!);
        return value ? { '--un-ring-color': value } : undefined;
      },
    ],
    // 兼容 var(--*) 简写语法。
    [/^bg-\((--[^)]+)\)$/, ([, variable]) => ({ 'background-color': `var(${variable})` })],
    [/^text-\((--[^)]+)\)$/, ([, variable]) => ({ color: `var(${variable})` })],
    [/^border-\((--[^)]+)\)$/, ([, variable]) => ({ 'border-color': `var(${variable})` })],
    [/^rounded-\((--[^)]+)\)$/, ([, variable]) => ({ 'border-radius': `var(${variable})` })],
    // 语义圆角通过独立变量回退避免被 LightningCSS 合并到更早的 rounded-[8px]，确保覆盖 @hamsterbase/ui 的 rounded-(--hub-radius-card)。
    [/^rounded-control$/, () => ({ 'border-radius': 'var(--hb-radius-control, 8px)' })],
    [/^rounded-panel$/, () => ({ 'border-radius': 'var(--hb-radius-panel, 12px)' })],
    [
      /^border-\(length:(--[^)]+)\)$/,
      ([, variable]) => ({ 'border-width': `var(${variable})`, 'border-style': 'solid' }),
    ],
    [
      /^border-t-\(length:(--[^)]+)\)$/,
      ([, variable]) => ({ 'border-top-width': `var(${variable})`, 'border-top-style': 'solid' }),
    ],
    [
      /^@container\/([a-z-]+)$/,
      ([, name]) => ({ 'container-type': 'inline-size', 'container-name': name }),
    ],
  ],
  variants: [
    (matcher) => {
      if (!matcher.startsWith('aria-invalid:')) return matcher;
      return {
        matcher: matcher.slice('aria-invalid:'.length),
        selector: (selector) => `${selector}[aria-invalid="true"]`,
      };
    },
    (matcher) => {
      if (!matcher.startsWith('not-first:')) return matcher;
      return {
        matcher: matcher.slice('not-first:'.length),
        selector: (selector) => `${selector}:not(:first-child)`,
      };
    },
    (matcher) => {
      if (!matcher.startsWith('starting:')) return matcher;
      return {
        matcher: matcher.slice('starting:'.length),
        parent: '@starting-style',
      };
    },
    (matcher) => {
      const match = matcher.match(/^@min-\[([^\]]+)\]\/([a-z-]+):/);
      if (!match) return matcher;
      const [, width, name] = match;
      return {
        matcher: matcher.slice(match[0].length),
        parent: `@container ${name} (min-width: ${width})`,
      };
    },
  ],
});
