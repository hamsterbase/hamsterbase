import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve('src') },
      {
        find: /^@hamsterbase-vendor\/([^/]+)/,
        replacement: path.resolve('packages/hamsterbase-vendor/$1/src'),
      },
    ],
  },
  plugins: [
    {
      name: 'sandboxed-preload',
      buildStart() {
        this.addWatchFile(path.resolve('src/electron/preload.cjs'));
      },
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'preload.cjs',
          source: readFileSync('src/electron/preload.cjs', 'utf8'),
        });
      },
    },
  ],
  build: {
    ssr: 'src/electron/main/main.ts',
    target: 'node22',
    outDir: 'dist-electron',
    rolldownOptions: { external: ['electron'], output: { entryFileNames: 'main.js' } },
  },
});
