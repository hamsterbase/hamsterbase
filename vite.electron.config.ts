import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve('src'),
      '@hamsterbase-vendor/synapse-sync': path.resolve(
        'packages/hamsterbase-vendor/synapse-sync/src',
      ),
      '@hamsterbase-vendor/synapse': path.resolve('packages/hamsterbase-vendor/synapse/src'),
    },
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
