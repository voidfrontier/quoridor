import { defineConfig } from 'vite';

export default defineConfig({
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: {
    // `npm run dev` serves the frontend; API and WebSockets go to `wrangler dev`.
    proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
  },
});
