import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import web from './vite.config';

export default mergeConfig(
  web,
  defineConfig({
    resolve: {
      alias: [
        {
          find: /^loro-crdt$/,
          replacement: fileURLToPath(new URL('./packages/mobile/loro.mjs', import.meta.url)),
        },
      ],
    },
    build: { outDir: 'dist-mobile', sourcemap: false },
  }),
);
