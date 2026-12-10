import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import web from './vite.config';

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const extensionRoot = path.join(appRoot, 'packages/extension');
const defaultEnsureLoroPath = path.join(appRoot, 'src/core/ensureLoroReady');
const mobileEnsureLoroPath = path.join(appRoot, 'packages/mobile/ensureLoroReady.mjs');
const iconSizes = [16, 32, 48, 128] as const;

export default mergeConfig(
  web,
  defineConfig({
    resolve: {
      alias: [
        {
          // MV3 扩展页面采用异步 Wasm 加载入口，避免主线程同步编译大体积 Wasm 受限。
          find: /^loro-crdt$/,
          replacement: fileURLToPath(new URL('./packages/mobile/loro.mjs', import.meta.url)),
        },
      ],
    },
    plugins: [
      {
        name: 'async-loro-init',
        enforce: 'pre',
        resolveId(source) {
          if (
            source === '@/core/ensureLoroReady' ||
            source === defaultEnsureLoroPath ||
            source === `${defaultEnsureLoroPath}.ts`
          ) {
            return mobileEnsureLoroPath;
          }
          return null;
        },
      },
      {
        name: 'hamsterbase-extension-assets',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'manifest.json',
            source: readFileSync(path.join(extensionRoot, 'manifest.json'), 'utf8'),
          });
          for (const size of iconSizes) {
            this.emitFile({
              type: 'asset',
              fileName: `icons/icon-${size}.png`,
              source: readFileSync(path.join(extensionRoot, `icons/icon-${size}.png`)),
            });
          }
        },
      },
    ],
    build: {
      outDir: 'dist-extension',
      emptyOutDir: true,
      sourcemap: false,
    },
  }),
);
