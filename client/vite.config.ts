import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          recharts: ['recharts'],
          xterm: ['@xterm/xterm', '@xterm/addon-fit'],
          codemirror: ['@uiw/react-codemirror', '@codemirror/theme-one-dark'],
          icons: ['lucide-react'],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4100',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:4100',
        ws: true,
      },
    },
  },
});
