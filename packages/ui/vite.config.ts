import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss()],
  build: {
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
