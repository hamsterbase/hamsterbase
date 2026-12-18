import {
  externalModuleRoots,
  modulePackageAliases,
  modulePackageNames,
  moduleUnoStylesPlugin,
  sourcePackageAliases,
} from '../../sourcePackages';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import UnoCSS from 'unocss/vite';
import { defineConfig } from 'vite';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(packageRoot, '../..');

export default defineConfig({
  root: packageRoot,
  base: '/',
  plugins: [
    moduleUnoStylesPlugin(),
    react(),
    UnoCSS({ configFile: path.join(appRoot, 'uno.config.ts') }),
  ],
  resolve: {
    dedupe: ['react', 'react-dom', 'lucide-react', 'clsx', '@dnd-kit/dom', '@dnd-kit/react'],
    alias: [
      { find: '@', replacement: path.join(appRoot, 'src') },
      ...sourcePackageAliases,
      ...modulePackageAliases,
    ],
  },
  optimizeDeps: {
    exclude: [...modulePackageNames],
  },
  server: {
    port: 5183,
    fs: {
      allow: [appRoot, ...externalModuleRoots],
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
