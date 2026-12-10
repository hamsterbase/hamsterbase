import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import UnoCSS from 'unocss/vite';
import { defineConfig } from 'vite';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(packageRoot, '../..');
const uiRoot = realpathSync(path.join(appRoot, 'node_modules/@hamsterbase/ui'));
const uiLinkedLocally = path.relative(appRoot, uiRoot).startsWith(`..${path.sep}`);

export default defineConfig({
  root: packageRoot,
  base: '/',
  plugins: [react(), UnoCSS({ configFile: path.join(appRoot, 'uno.config.ts') })],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': path.join(appRoot, 'src'),
      '@hamsterbase-vendor/hast': path.join(appRoot, 'packages/hamsterbase-vendor/hast/src'),
      '@hamsterbase-vendor/snapshot-to-html/parse': path.join(
        appRoot,
        'packages/hamsterbase-vendor/snapshot-to-html/src/parse.ts',
      ),
      '@hamsterbase-vendor/snapshot-to-html': path.join(
        appRoot,
        'packages/hamsterbase-vendor/snapshot-to-html/src/index.ts',
      ),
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
    },
  },
  optimizeDeps: {
    exclude: [
      ...(uiLinkedLocally ? ['@hamsterbase/ui'] : []),
      '@hamsterbase-vendor/snapshot-to-html',
    ],
  },
  server: {
    port: 5183,
    fs: {
      allow: [appRoot, uiRoot],
    },
  },
  preview: {
    port: 4183,
  },
  build: {
    outDir: path.join(packageRoot, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
  },
});
