import { sourcePackages } from './sourcePackages';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const appRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': path.join(appRoot, 'src'),
      ...sourcePackages,
    },
  },
  build: {
    outDir: 'dist-extension',
    emptyOutDir: false,
    target: 'es2022',
    sourcemap: false,
    lib: {
      entry: path.join(appRoot, 'packages/extension/background.ts'),
      formats: ['es'],
      fileName: () => 'background.js',
    },
  },
});
