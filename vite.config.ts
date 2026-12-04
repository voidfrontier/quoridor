import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import serviceWorker from './scripts/build/sw-plugin.mjs';
import seo from './scripts/seo/vite-plugin-seo';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // serviceWorker runs last so its precache list sees every file the build wrote.
  plugins: [seo(), serviceWorker({ template: 'src/sw.template.js', appVersion: pkg.version })],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: {
    // `npm run dev` serves the frontend; API, WebSockets and the analytics proxy go to `wrangler dev`.
    proxy: {
      '/api': { target: 'http://localhost:8787', ws: true },
      '/qpx': { target: 'http://localhost:8787' },
    },
  },
});
