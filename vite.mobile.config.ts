import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import webConfig from './vite.config';

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const defaultEnsureLoroPath = path.join(appRoot, 'src/core/ensureLoroReady');
const mobileEnsureLoroPath = path.join(appRoot, 'packages/mobile/ensureLoroReady.mjs');

export default mergeConfig(
  webConfig,
  defineConfig({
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
        name: 'mobile-startup-background',
        transformIndexHtml: () => [
          {
            tag: 'script',
            injectTo: 'head-prepend',
            // 首屏在入口模块加载前选好主题，直接使用 app.css 的画布背景。
            children: `{
              let theme;
              try { theme = localStorage.getItem('theme'); } catch {}
              if (theme !== 'light' && theme !== 'dark') {
                theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
              }
              document.documentElement.dataset.theme = theme;
            }`,
          },
        ],
      },
    ],
    resolve: {
      alias: [
        {
          find: /^loro-crdt$/,
          replacement: fileURLToPath(new URL('./packages/mobile/loro.mjs', import.meta.url)),
        },
      ],
    },
    build: { target: 'chrome87', outDir: 'dist-mobile', sourcemap: false },
  }),
);
