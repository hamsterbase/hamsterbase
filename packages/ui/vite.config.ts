import { defineConfig } from 'vite';
import UnoCSS from 'unocss/vite';
import { createDesktopUnoConfig, createMobileUnoConfig } from './uno.config.ts';

export default defineConfig(({ mode }) => ({
  plugins: [UnoCSS({ configFile: false, ...(mode === 'mobile' ? createMobileUnoConfig() : createDesktopUnoConfig()) })],
  build: {
    target: ['chrome87', 'es2020'],
    outDir: mode === 'mobile' ? 'dist/mobile' : 'dist',
    lib: {
      entry: mode === 'mobile' ? 'src/mobile/library.ts' : 'src/library.ts',
      formats: ['es'],
      fileName: 'index',
      cssFileName: 'styles',
    },
    rolldownOptions: {
      external: [/^react(?:\/|$)/, /^@dnd-kit\//, 'clsx/lite', 'lucide-react'],
      // 组件使用了 hooks；整包标记为客户端模块，供 Next.js App Router 直接引入。
      output: { banner: "'use client';" },
    },
    minify: false,
  },
}));
