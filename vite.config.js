import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 800 },
  // the dev server is opened from other devices over Tailscale (*.ts.net)
  server: { allowedHosts: ['.ts.net'] },
});
