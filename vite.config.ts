import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 3000 },
  test: { testTimeout: 120000 },
} as never);
