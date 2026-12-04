import { defineConfig } from 'vite';
import { pwa } from './build/pwa-plugin';

// Base path: BASE_PATH env or `vite build --base=/play/upend/`. Defaults to "/".
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [pwa('upend')],
  build: { chunkSizeWarningLimit: 900 },
  server: { host: '127.0.0.1', port: 5397, strictPort: true },
  preview: { host: '127.0.0.1', port: 5398, strictPort: true },
});
