import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createGenerator, type UserConfig as UnoUserConfig } from 'unocss';
import { loadConfigFromFile, type Plugin } from 'vite';
import config from './tsconfig.app.json';

function resolvePathEntry(candidates: readonly string[]): string {
  for (const entry of candidates) {
    const clean = entry.replace(/\/\*$/, '');
    const full = path.resolve(import.meta.dirname, clean);
    if (existsSync(full)) return full;
  }
  return path.resolve(import.meta.dirname, candidates[0]!.replace(/\/\*$/, ''));
}

export const sourcePackages = Object.fromEntries(
  Object.entries(config.compilerOptions.paths)
    .filter(([name]) => name.startsWith('@hamsterbase/'))
    .map(([name, entries]) => [name, resolvePathEntry(entries)]),
);

export const sourcePackageAliases = Object.entries(sourcePackages).map(([name, replacement]) => ({
  find: new RegExp('^' + name + '$'),
  replacement,
}));

const resolvedModulePaths = Object.fromEntries(
  Object.entries(config.compilerOptions.paths)
    .filter(([name]) => name.startsWith('@hamsterbase-modules/'))
    .sort(([a], [b]) => b.length - a.length)
    .map(([name, entries]) => [name, resolvePathEntry(entries)]),
);

const UNO_STYLE_MODULES = ['@hamsterbase-modules/ui', '@hamsterbase-modules/ui-mobile'] as const;
const unoStyleVirtualIds = new Map<string, string>(
  UNO_STYLE_MODULES.map((mod) => [
    `${mod}/styles.css`,
    `\0hamsterbase-modules-uno:${mod}/styles.css`,
  ]),
);

// 按路径长度降序排列，避免 Vite 对象形式 alias 中短前缀抢先匹配子路径（如 /parse、/styles.css）。
// UI 模块的 /styles.css 映射到虚拟 ID，由 moduleUnoStylesPlugin 合成基础样式与 UnoCSS 工具类；
// 预构建模块（tsconfig 指向 .d.ts）在运行时解析到同目录 .js 入口。
export const modulePackages = Object.fromEntries(
  Object.entries(resolvedModulePaths).map(([name, target]) => {
    let runtimeTarget = target;
    if (target.endsWith('.d.ts') && existsSync(target.slice(0, -'.d.ts'.length) + '.js')) {
      runtimeTarget = target.slice(0, -'.d.ts'.length) + '.js';
    } else if (
      target.endsWith('.d.mts') &&
      existsSync(target.slice(0, -'.d.mts'.length) + '.mjs')
    ) {
      runtimeTarget = target.slice(0, -'.d.mts'.length) + '.mjs';
    }
    return [name, unoStyleVirtualIds.get(name) ?? runtimeTarget];
  }),
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const modulePackageAliases = Object.entries(modulePackages).map(([name, replacement]) => ({
  // 仅精确匹配入口或带查询参数的入口（如 style.css?inline），避免短模块名抢先匹配子路径。
  find: new RegExp(`^${escapeRegExp(name)}(?=\\?|$)`),
  replacement,
}));

export const modulePackageNames = Object.keys(resolvedModulePaths);

const modulesBase = path.resolve(import.meta.dirname, '../../modules');

export const externalModuleRoots = [
  ...new Set(
    Object.values(resolvedModulePaths)
      .filter((target) => target.startsWith(modulesBase + path.sep))
      .map((target) =>
        path.join(modulesBase, path.relative(modulesBase, target).split(path.sep)[0]!),
      ),
  ),
];

function collectTsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectTsFiles(full));
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) files.push(full);
  }
  return files;
}

interface UnoStyleEntry {
  readonly specifier: string;
  readonly virtualId: string;
  readonly libraryCssPath: string;
  readonly unoConfigPath: string;
  readonly srcDir: string;
}

/** 将 @hamsterbase-modules/ui 与 ui-mobile 的基础样式和独立 UnoCSS 规则合成为完整样式入口。 */
export function moduleUnoStylesPlugin(): Plugin {
  const entries: UnoStyleEntry[] = [];
  for (const mod of UNO_STYLE_MODULES) {
    const libraryCssPath = resolvedModulePaths[`${mod}/styles.css`];
    const unoConfigPath = resolvedModulePaths[`${mod}/uno`];
    if (!libraryCssPath || !unoConfigPath) continue;
    entries.push({
      specifier: `${mod}/styles.css`,
      virtualId: `\0hamsterbase-modules-uno:${mod}/styles.css`,
      libraryCssPath,
      unoConfigPath,
      srcDir: path.dirname(unoConfigPath),
    });
  }
  const bySpecifier = new Map(entries.map((entry) => [entry.specifier, entry]));
  const byVirtualId = new Map(entries.map((entry) => [entry.virtualId, entry]));
  const generatorCache = new Map<string, ReturnType<typeof createGenerator>>();

  async function getGenerator(entry: UnoStyleEntry) {
    let pending = generatorCache.get(entry.specifier);
    if (!pending) {
      pending = (async () => {
        const loaded = await loadConfigFromFile(
          { command: 'build', mode: 'production' },
          entry.unoConfigPath,
        );
        if (!loaded) {
          throw new Error(`无法加载模块 UnoCSS 配置：${entry.unoConfigPath}`);
        }
        return createGenerator(loaded.config as unknown as UnoUserConfig);
      })();
      generatorCache.set(entry.specifier, pending);
    }
    return pending;
  }

  return {
    name: 'hamsterbase-module-uno-styles',
    enforce: 'pre',
    resolveId(source) {
      if (byVirtualId.has(source)) return source;
      const entry = bySpecifier.get(source);
      return entry ? entry.virtualId : null;
    },
    async load(id) {
      const entry = byVirtualId.get(id);
      if (!entry) return null;
      const uno = await getGenerator(entry);
      const tokens = new Set<string>();
      const files = [
        ...collectTsFiles(path.join(entry.srcDir, 'components')),
        ...collectTsFiles(path.join(entry.srcDir, 'utils')),
      ];
      for (const file of files) {
        await uno.applyExtractors(readFileSync(file, 'utf8'), file, tokens);
      }
      const { css } = await uno.generate(tokens, { preflights: true });
      const importPath = entry.libraryCssPath.replace(/\\/g, '/');
      return `@import ${JSON.stringify(importPath)};\n${css}`;
    },
    handleHotUpdate({ file, server }) {
      const normalized = path.resolve(file);
      for (const entry of entries) {
        if (!normalized.startsWith(entry.srcDir + path.sep)) continue;
        if (normalized === path.resolve(entry.unoConfigPath)) {
          generatorCache.delete(entry.specifier);
        }
        const mod = server.moduleGraph.getModuleById(entry.virtualId);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
          return [mod];
        }
      }
      return undefined;
    },
  };
}
