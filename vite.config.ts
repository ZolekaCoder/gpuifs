import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Renderer bundle. Loaded by Electron from dist/index.html (relative base).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
