import { defineConfig } from 'vite';

// base './' so the built game works from any static host or sub-folder
export default defineConfig({
  base: './',
  server: { host: true, port: 5173 },
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
});
