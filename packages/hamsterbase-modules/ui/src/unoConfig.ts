import path from 'node:path';
import {
  presetWind3,
  type Postprocessor,
  type Rule,
  type UserConfig,
  type Variant,
} from 'unocss';

const srcDir = import.meta.dirname;

const SANS_FONT_STACK =
  'var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", "Noto Sans", Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji")';

// Chrome 87 兼容后处理：为 dvh、mask-image、safe center 补齐前置回退。
const chrome87Postprocess: Postprocessor = (util) => {
  const next: typeof util.entries = [];
  for (const entry of util.entries) {
    const [prop, raw] = entry;
    if (typeof raw === 'string') {
      if (/\ddvh\b/.test(raw)) {
        next.push([prop, raw.replace(/(\d)dvh\b/g, '$1vh')]);
      } else if (prop === 'mask-image') {
        next.push(['-webkit-mask-image', raw]);
      } else if (prop === 'align-items' && raw === 'safe center') {
        next.push([prop, 'center']);
      } else if (prop === 'transform' && raw.includes('translateZ(var(--')) {
        entry[1] = raw
          .replace(/\s*translateZ\(var\(--[\w-]+\)\)/g, '')
          .replace(/\s*rotate[XYZ]\(var\(--[\w-]+\)\)/g, '')
          .replace(/\s*scaleZ\(var\(--[\w-]+\)\)/g, '');
      }
    }
    next.push(entry);
  }
  util.entries = next;
};

const desktopVariants: Variant[] = [
  {
    name: 'data-boolean',
    match(matcher) {
      const match = matcher.match(/^data-([a-z][a-z0-9-]*):/);
      if (!match) return;
      return {
        matcher: matcher.slice(match[0].length),
        selector: (s) => `${s}[data-${match[1]}]`,
      };
    },
  },
  {
    name: 'not-aria-invalid',
    match(matcher) {
      if (!matcher.startsWith('not-aria-invalid:')) return;
      return {
        matcher: matcher.slice('not-aria-invalid:'.length),
        selector: (s) => `${s}:not([aria-invalid="true"])`,
      };
    },
  },
  {
    name: 'open-attr',
    order: -10,
    match(matcher) {
      if (!matcher.startsWith('open:')) return;
      return {
        matcher: matcher.slice('open:'.length),
        selector: (s) => `${s}[open]`,
      };
    },
  },
];

const desktopTheme = {
  fontFamily: {
    sans: SANS_FONT_STACK,
  },
  blur: {
    sm: '8px',
  },
  aria: {
    invalid: 'invalid="true"',
  },
  boxShadow: {
    'hub-xs': 'var(--hub-shadow-xs)',
    'hub-sm': 'var(--hub-shadow-sm)',
    'hub-sm-hover': 'var(--hub-shadow-sm-hover)',
    'hub-md': 'var(--hub-shadow-md)',
    'hub-lg': 'var(--hub-shadow-lg)',
  },
  borderRadius: {
    'hub-sm': 'var(--hub-radius-sm)',
    'hub-lg': 'var(--hub-radius-lg)',
  },
  colors: {
    'hub-bg': 'var(--hub-bg)',
    'hub-bg-panel': 'var(--hub-bg-panel)',
    'hub-bg-control': 'var(--hub-bg-control)',
    'hub-bg-hover': 'var(--hub-bg-hover)',
    'hub-bg-hover-soft': 'var(--hub-bg-hover-soft)',
    'hub-bg-hover-subtle': 'var(--hub-bg-hover-subtle)',
    'hub-bg-overlay-hover': 'var(--hub-bg-overlay-hover)',
    'hub-bg-inactive-hover': 'var(--hub-bg-inactive-hover)',
    'hub-bg-muted': 'var(--hub-bg-muted)',
    'hub-bg-selected': 'var(--hub-bg-selected)',
    'hub-bg-inactive': 'var(--hub-bg-inactive)',
    'hub-bg-overlay': 'var(--hub-bg-overlay)',
    'hub-bg-emphasized': 'var(--hub-bg-emphasized)',
    'hub-fg-control': 'var(--hub-fg-control)',
    'hub-fg-title': 'var(--hub-fg-title)',
    'hub-fg-placeholder': 'var(--hub-fg-placeholder)',
    'hub-border-panel': 'var(--hub-border-panel)',
    'hub-fg': 'var(--hub-fg)',
    'hub-fg-strong': 'var(--hub-fg-strong)',
    'hub-fg-secondary': 'var(--hub-fg-secondary)',
    'hub-fg-muted': 'var(--hub-fg-muted)',
    'hub-fg-faint': 'var(--hub-fg-faint)',
    'hub-border': 'var(--hub-border)',
    'hub-border-control': 'var(--hub-border-control)',
    'hub-border-control-hover': 'var(--hub-border-control-hover)',
    'hub-border-strong': 'var(--hub-border-strong)',
    'hub-border-subtle': 'var(--hub-border-subtle)',
    'hub-primary-solid': 'var(--hub-primary-solid)',
    'hub-primary-contrast': 'var(--hub-primary-contrast)',
    'hub-primary-solid-hover': 'var(--hub-primary-solid-hover)',
    'hub-error-solid': 'var(--hub-error-solid)',
    'hub-error-contrast': 'var(--hub-error-contrast)',
    'hub-error-solid-hover': 'var(--hub-error-solid-hover)',
    'hub-success-solid': 'var(--hub-success-solid)',
    'hub-success-contrast': 'var(--hub-success-contrast)',
    'hub-focus-ring': 'var(--hub-focus-ring)',
  },
};

const desktopRules: Rule[] = [
  [/^font-\[(\d+)\]$/, ([, weight]) => ({ 'font-weight': weight })],
  [/^stroke-\[(\d+(?:\.\d+)?)\]$/, ([, width]) => ({ 'stroke-width': width })],
  ['wrap-anywhere', { 'overflow-wrap': 'anywhere' }],
  [
    'items-center-safe',
    [
      ['align-items', 'center'],
      ['align-items', 'safe center'],
    ],
  ],
  [/^rounded-\((--[\w-]+)\)$/, ([, v]) => ({ 'border-radius': `var(${v})` })],
  [
    /^rounded-t-\((--[\w-]+)\)$/,
    ([, v]) => ({
      'border-top-left-radius': `var(${v})`,
      'border-top-right-radius': `var(${v})`,
    }),
  ],
  [
    /^rounded-b-\((--[\w-]+)\)$/,
    ([, v]) => ({
      'border-bottom-left-radius': `var(${v})`,
      'border-bottom-right-radius': `var(${v})`,
    }),
  ],
  [/^border-\(length:(--[\w-]+)\)$/, ([, v]) => ({ 'border-width': `var(${v})` })],
  [
    /^ring-\(length:(--[\w-]+)\)$/,
    ([, v]) => ({
      '--un-ring-width': `var(${v})`,
      '--un-ring-offset-shadow':
        'var(--un-ring-inset) 0 0 0 var(--un-ring-offset-width) var(--un-ring-offset-color)',
      '--un-ring-shadow':
        'var(--un-ring-inset) 0 0 0 calc(var(--un-ring-width) + var(--un-ring-offset-width)) var(--un-ring-color)',
      'box-shadow': 'var(--un-ring-offset-shadow), var(--un-ring-shadow), var(--un-shadow)',
    }),
  ],
  [/^duration-\((--[\w-]+)\)$/, ([, v]) => ({ 'transition-duration': `var(${v})` })],
  [/^ease-\((--[\w-]+)\)$/, ([, v]) => ({ 'transition-timing-function': `var(${v})` })],
  [/^z-\((--[\w-]+)\)$/, ([, v]) => ({ 'z-index': `var(${v})` })],
  [/^w-\((--[\w-]+)\)$/, ([, v]) => ({ width: `var(${v})` })],
  [/^h-\((--[\w-]+)\)$/, ([, v]) => ({ height: `var(${v})` })],
  [/^size-\((--[\w-]+)\)$/, ([, v]) => ({ width: `var(${v})`, height: `var(${v})` })],
  [/^min-w-\((--[\w-]+)\)$/, ([, v]) => ({ 'min-width': `var(${v})` })],
  [/^max-w-\((--[\w-]+)\)$/, ([, v]) => ({ 'max-width': `var(${v})` })],
  [/^min-h-\((--[\w-]+)\)$/, ([, v]) => ({ 'min-height': `var(${v})` })],
  [/^max-h-\((--[\w-]+)\)$/, ([, v]) => ({ 'max-height': `var(${v})` })],
  [
    /^text-hub-(xs|sm|md|lg|xl)$/,
    ([, size]) => ({ 'font-size': `var(--hub-font-size-${size})` }),
  ],
  [
    'bg-hub-error-solid/10',
    [
      ['background-color', 'rgba(201, 54, 69, 0.1)'],
      ['background-color', 'color-mix(in srgb, var(--hub-error-solid) 10%, transparent)'],
    ],
  ],
  [
    'hub-scroll-fade-top',
    [
      [
        'background-image',
        'linear-gradient(to bottom, #ffffff, rgba(255, 255, 255, 0.9), rgba(255, 255, 255, 0.5))',
      ],
      [
        'background-image',
        'linear-gradient(to bottom, var(--hub-bg-panel), color-mix(in srgb, var(--hub-bg-panel) 90%, transparent), color-mix(in srgb, var(--hub-bg-panel) 50%, transparent))',
      ],
    ],
  ],
  [
    'hub-scroll-fade-bottom',
    [
      [
        'background-image',
        'linear-gradient(to top, #ffffff, rgba(255, 255, 255, 0.9), rgba(255, 255, 255, 0.5))',
      ],
      [
        'background-image',
        'linear-gradient(to top, var(--hub-bg-panel), color-mix(in srgb, var(--hub-bg-panel) 90%, transparent), color-mix(in srgb, var(--hub-bg-panel) 50%, transparent))',
      ],
    ],
  ],
];

export interface DesktopUnoOptions {
  readonly extraFiles?: readonly string[];
  readonly extraInclude?: readonly RegExp[];
}

export function createDesktopUnoConfig(options: DesktopUnoOptions = {}): UserConfig {
  return {
    content: {
      pipeline: {
        include: [
          /src\/(?:components|utils)\/.*\.(?:ts|tsx)$/,
          ...(options.extraInclude ?? []),
        ],
      },
      filesystem: [
        path.join(srcDir, 'components/**/*.{ts,tsx}'),
        path.join(srcDir, 'utils/**/*.{ts,tsx}'),
        ...(options.extraFiles ?? []),
      ],
    },
    presets: [presetWind3()],
    theme: desktopTheme,
    rules: desktopRules,
    variants: desktopVariants,
    postprocess: [chrome87Postprocess],
  };
}

export default createDesktopUnoConfig();
