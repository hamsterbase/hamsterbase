import {
  externalModuleRoots,
  modulePackageAliases,
  modulePackageNames,
  modulePackages,
  moduleUnoStylesPlugin,
  sourcePackageAliases,
  sourcePackages,
} from './sourcePackages';
import UnoCSS from 'unocss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { createReadStream, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig, type Plugin } from 'vite';

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const ebookLib = path.dirname(modulePackages['@hamsterbase-modules/ebook']!);

/** 电子书 SDK 要求 worker 与 wasm 位于同一目录，按固定文件名加载。 */
function ebookRuntimeAssets(): Plugin {
  const files: Record<string, string> = {
    'LICENSE.pdfium': 'text/plain',
    'LICENSE.fflate': 'text/plain',
    'LICENSE.embedpdf': 'text/plain',
    'LICENSE.noble-hashes': 'text/plain',
    'LICENSE.opencc': 'text/plain',
    'ebook.worker.js': 'text/javascript',
    'pdf.worker.js': 'text/javascript',
    'pdfium.wasm': 'application/wasm',
    'pdfium-range.wasm': 'application/wasm',
  };
  return {
    name: 'ebook-runtime-assets',
    configureServer(server) {
      server.middlewares.use('/assets/ebook/', (request, response, next) => {
        const name = (request.url ?? '').split('?')[0]!.replace(/^\//, '');
        const type = Object.hasOwn(files, name) && files[name];
        if (!type) return next();
        response.setHeader('Content-Type', type);
        createReadStream(path.join(ebookLib, name)).on('error', next).pipe(response);
      });
    },
    generateBundle() {
      for (const name of Object.keys(files))
        this.emitFile({
          type: 'asset',
          fileName: `assets/ebook/${name}`,
          source: readFileSync(path.join(ebookLib, name)),
        });
    },
  };
}

export const sharedConfig = defineConfig({
  plugins: [
    moduleUnoStylesPlugin(),
    react(),
    UnoCSS({ configFile: path.join(appRoot, 'uno.config.ts') }),
  ],
  resolve: {
    dedupe: [
      'react',
      'react-dom',
      'lucide-react',
      'clsx',
      '@dnd-kit/dom',
      '@dnd-kit/react',
      'loro-crdt',
    ],
    alias: [
      { find: '@', replacement: path.join(appRoot, 'src') },
      ...sourcePackageAliases,
      ...modulePackageAliases,
    ],
  },
  optimizeDeps: {
    // Loro 的 bundler 入口需要由 Vite 原生处理 .wasm 与顶层 await。
    // 预打包会把 wasm import 留成未初始化的 namespace，首次创建 LoroDoc
    // 时表现为 “Cannot read properties of undefined (reading 'memory')”。
    exclude: [...Object.keys(sourcePackages), ...modulePackageNames, 'loro-crdt'],
  },
  server: {
    allowedHosts: ['hamsterbase-next.local'],
    fs: {
      allow: [appRoot, ...externalModuleRoots],
      // 自定义 deny 会覆盖 Vite 默认规则，保留这些规则并加入公证凭据文件。
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        'electronPackEnv.json',
      ],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});

export default mergeConfig(sharedConfig, {
  define: { 'import.meta.env.HB_EBOOKS': 'true' },
  plugins: [ebookRuntimeAssets()],
});
