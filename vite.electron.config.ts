import { modulePackageAliases, sourcePackageAliases } from './sourcePackages';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve('src') },
      ...sourcePackageAliases,
      ...modulePackageAliases,
    ],
  },
  plugins: [
    {
      name: 'sandboxed-preload',
      buildStart() {
        this.addWatchFile(path.resolve('src/electron/preload.cjs'));
        this.addWatchFile(path.resolve('packages/electron/icon.png'));
      },
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'preload.cjs',
          source: readFileSync('src/electron/preload.cjs', 'utf8'),
        });
        this.emitFile({
          type: 'asset',
          fileName: 'tray-icon.png',
          source: readFileSync('packages/electron/icon.png'),
        });
      },
    },
  ],
  build: {
    ssr: 'src/electron/main/main.ts',
    target: 'node22',
    outDir: 'dist-electron',
    // updater 使用 CommonJS 延迟加载平台实现，由 electron-builder 连同生产依赖放入 asar。
    rolldownOptions: {
      external: ['electron', 'electron-updater', 'js-yaml'],
      output: { entryFileNames: 'main.js' },
    },
  },
});
