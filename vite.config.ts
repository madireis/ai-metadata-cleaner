import path from 'path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/react-aria') || id.includes('node_modules/@react-aria') || id.includes('node_modules/@react-stately')) {
            return 'vendor-aria';
          }
          if (id.includes('node_modules/animejs')) {
            return 'vendor-anime';
          }
          if (id.includes('node_modules/@untitledui/icons')) {
            return 'vendor-icons';
          }
        },
      },
    },
  },
});
