import path from 'node:path';
import {
  presetWind3,
  type Postprocessor,
  type Rule,
  type UserConfig,
  type Variant,
} from 'unocss';

const srcDir = import.meta.dirname;

// Chrome 87 兼容后处理：为 dvh、mask-image、safe center、color-mix 补齐前置回退。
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
      } else if (
        prop === 'background-color' &&
        /color-mix\(\s*in\s+srgb\s*,\s*var\(--hbm-fg-danger\)\s+10%\s*,\s*var\(--hbm-bg-panel\)\s*\)/.test(
          raw,
        )
      ) {
        next.push([prop, 'rgba(173, 7, 7, 0.1)']);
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

const sharedVariants: Variant[] = [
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

const mobileTheme = {
  boxShadow: {
    sm: 'var(--hbm-shadow-sm)',
    float: 'var(--hbm-shadow-float)',
  },
  colors: {
    panel: 'var(--hbm-bg-panel)',
    muted: 'var(--hbm-bg-muted)',
    pressed: 'var(--hbm-bg-pressed)',
    selected: 'var(--hbm-bg-selected)',
    overlay: 'var(--hbm-bg-overlay)',
    fg: 'var(--hbm-fg)',
    'muted-fg': 'var(--hbm-fg-muted)',
    faint: 'var(--hbm-fg-faint)',
    danger: 'var(--hbm-fg-danger)',
    primary: 'var(--hbm-primary-solid)',
    'primary-contrast': 'var(--hbm-primary-contrast)',
    line: 'var(--hbm-border)',
  },
};

const mobileRules: Rule[] = [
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
      '--hbm-un-ring-width': `var(${v})`,
      '--hbm-un-ring-offset-shadow':
        'var(--hbm-un-ring-inset) 0 0 0 var(--hbm-un-ring-offset-width) var(--hbm-un-ring-offset-color)',
      '--hbm-un-ring-shadow':
        'var(--hbm-un-ring-inset) 0 0 0 calc(var(--hbm-un-ring-width) + var(--hbm-un-ring-offset-width)) var(--hbm-un-ring-color)',
      'box-shadow':
        'var(--hbm-un-ring-offset-shadow), var(--hbm-un-ring-shadow), var(--hbm-un-shadow)',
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
  ['text-xs', { 'font-size': 'var(--hbm-font-size-xs)', 'line-height': 'calc(1 / 0.75)' }],
  ['text-sm', { 'font-size': 'var(--hbm-font-size-sm)', 'line-height': 'calc(1.25 / 0.875)' }],
  ['text-md', { 'font-size': 'var(--hbm-font-size-md)' }],
];

// 移动端只提取带 `hbm:` 前缀的工具类，避免无前缀类泄漏到宿主页面。
const HBM_TOKEN_RE = /hbm:(?:[^\s"'`<>,;[\]()]|\[(?:[^[\]]|\[[^[\]]*\])*\]|\([^()]*\))+/g;

const mobileExtractor = {
  name: 'hbm-prefix-extractor',
  order: 0,
  extract({ code }: { code: string }) {
    const matched = code.match(HBM_TOKEN_RE);
    return matched ? new Set(matched) : undefined;
  },
};

const mobilePrefixVariant: Variant = {
  name: 'hbm-prefix',
  order: -100,
  match(matcher) {
    if (!matcher.startsWith('hbm:')) return;
    return { matcher: matcher.slice(4) };
  },
};

// 移动端间距统一按 --hbm-space 缩放，并将 group 祖先选择器对齐为 hbm:group。
const mobilePostprocess: Postprocessor = (util) => {
  util.selector = util.selector.replace(/\.group\\\//g, '.hbm\\:group\\/');
  for (const entry of util.entries) {
    const [, raw] = entry;
    if (typeof raw === 'string') {
      const remMatch = raw.match(/^(-?\d+(?:\.\d+)?)rem$/);
      if (remMatch) {
        const factor = Number(remMatch[1]) * 4;
        entry[1] = `calc(var(--hbm-space) * ${factor})`;
      }
    }
  }
  chrome87Postprocess(util);
};

export function createMobileUnoConfig(): UserConfig {
  return {
    content: {
      pipeline: {
        include: [/src\/(?:components|utils)\/.*\.(?:ts|tsx)$/],
      },
      filesystem: [
        path.join(srcDir, 'components/**/*.{ts,tsx}'),
        path.join(srcDir, 'utils/**/*.{ts,tsx}'),
      ],
    },
    presets: [presetWind3({ variablePrefix: 'hbm-un-' })],
    extractorDefault: false,
    extractors: [mobileExtractor],
    theme: mobileTheme,
    rules: mobileRules,
    variants: [mobilePrefixVariant, ...sharedVariants],
    postprocess: [mobilePostprocess],
  };
}

export default createMobileUnoConfig();
