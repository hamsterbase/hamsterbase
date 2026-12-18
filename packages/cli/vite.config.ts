import { modulePackageAliases, sourcePackageAliases } from '../../sourcePackages';
import path from 'node:path';
import { defineConfig } from 'vite';

const app = path.resolve(import.meta.dirname, '../..');

export default defineConfig({
  resolve: {
    alias: [
      { find: '@', replacement: path.join(app, 'src') },
      ...sourcePackageAliases,
      ...modulePackageAliases,
    ],
  },
  // Loro 的 Node 入口从自己的 npm 包加载 WASM。
  ssr: { noExternal: true, external: ['cac', 'loro-crdt'] },
  build: {
    ssr: 'src/cli.ts',
    target: 'node22',
    rolldownOptions: { output: { entryFileNames: 'cli.js' } },
  },
});
