import UnoCSS from 'unocss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const uiRoot = realpathSync(path.join(appRoot, 'node_modules/@hamsterbase/ui'));
const uiLinkedLocally = path.relative(appRoot, uiRoot).startsWith(`..${path.sep}`);

export default defineConfig({
  plugins: [react(), UnoCSS({ configFile: path.join(appRoot, 'uno.config.ts') })],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': path.join(appRoot, 'src'),
      '@hamsterbase-vendor/synapse-sync': path.join(
        appRoot,
        'packages/hamsterbase-vendor/synapse-sync/src',
      ),
      '@hamsterbase-vendor/synapse': path.join(appRoot, 'packages/hamsterbase-vendor/synapse/src'),
      '@hamsterbase-vendor/snapshot-to-html/parse': path.join(
        appRoot,
        'packages/hamsterbase-vendor/snapshot-to-html/src/parse.ts',
      ),
      '@hamsterbase-vendor/snapshot-to-html/transform': path.join(
        appRoot,
        'packages/hamsterbase-vendor/snapshot-to-html/src/transform.ts',
      ),
      '@hamsterbase-vendor/snapshot-to-html': path.join(
        appRoot,
        'packages/hamsterbase-vendor/snapshot-to-html/src/index.ts',
      ),
      '@hamsterbase-vendor/hast': path.join(appRoot, 'packages/hamsterbase-vendor/hast/src'),
      '@hamsterbase-vendor/mhtml2html': path.join(
        appRoot,
        'packages/hamsterbase-vendor/mhtml2html/src/index.ts',
      ),
      '@hamsterbase-vendor/node-bplist-parser': path.join(
        appRoot,
        'packages/hamsterbase-vendor/node-bplist-parser/src/index.ts',
      ),
      '@hamsterbase-vendor/quoted-printable': path.join(
        appRoot,
        'packages/hamsterbase-vendor/quoted-printable/src/index.ts',
      ),
      '@hamsterbase-vendor/highlighter': path.join(
        appRoot,
        'packages/hamsterbase-vendor/highlighter/src/index.ts',
      ),
      '@hamsterbase-vendor/marker': path.join(
        appRoot,
        'packages/hamsterbase-vendor/marker/src/index.ts',
      ),
      '@hamsterbase-vendor/reading-position': path.join(
        appRoot,
        'packages/hamsterbase-vendor/reading-position/src/index.ts',
      ),
      '@hamsterbase-vendor/translation-blocks': path.join(
        appRoot,
        'packages/hamsterbase-vendor/translation-blocks/src/index.ts',
      ),
      '@hamsterbase-vendor/local-cache': path.join(
        appRoot,
        'packages/hamsterbase-vendor/local-cache/src/index.ts',
      ),
      '@hamsterbase-vendor/runes': path.join(
        appRoot,
        'packages/hamsterbase-vendor/runes/src/index.ts',
      ),
    },
  },
  optimizeDeps: {
    // Loro 的 bundler 入口需要由 Vite 原生处理 .wasm 与顶层 await。
    // 预打包会把 wasm import 留成未初始化的 namespace，首次创建 LoroDoc
    // 时表现为 “Cannot read properties of undefined (reading 'memory')”。
    exclude: [
      // 本地链接的组件库重新构建后，开发服务器直接读取产物。
      ...(uiLinkedLocally ? ['@hamsterbase/ui', '@hamsterbase/ui/mobile'] : []),
      '@hamsterbase-vendor/synapse',
      '@hamsterbase-vendor/synapse-sync',
      '@hamsterbase-vendor/snapshot-to-html',
      '@hamsterbase-vendor/highlighter',
      '@hamsterbase-vendor/marker',
      '@hamsterbase-vendor/reading-position',
      '@hamsterbase-vendor/translation-blocks',
      '@hamsterbase-vendor/local-cache',
      'loro-crdt',
    ],
  },
  server: {
    allowedHosts: ['hamsterbase-next.local'],
    fs: {
      allow: [appRoot, uiRoot],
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
