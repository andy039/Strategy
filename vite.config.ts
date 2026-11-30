import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 3000 },
  // i dati del mondo come JSON.parse: molto più veloce da interpretare di un letterale JS
  json: { stringify: true },
  test: { testTimeout: 120000 },
} as never);
