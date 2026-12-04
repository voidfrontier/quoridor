// SEO helpers for the Vite build:
//  - replaces %SITE_URL% in index.html with the public origin (canonical, og:url, og:image, JSON-LD),
//  - emits robots.txt and sitemap.xml pointing at that origin.
// The origin comes from VITE_SITE_URL (set in .env.production); dev falls back to the dev server.
import type { Plugin } from 'vite';
import { loadEnv } from 'vite';

export function normalizeSiteUrl(raw: string | undefined, fallback: string): string {
  const url = (raw || '').trim() || fallback;
  return url.replace(/\/+$/, '');
}

export function robotsTxt(site: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /qpx/',
    '',
    `Sitemap: ${site}/sitemap.xml`,
    '',
  ].join('\n');
}

export function sitemapXml(site: string, lastmod: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url><loc>${site}/</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
    '</urlset>',
    '',
  ].join('\n');
}

export default function seo(): Plugin {
  let site = 'http://localhost:5173';
  return {
    name: 'quoridor-seo',
    configResolved(config) {
      const env = loadEnv(config.mode, config.envDir || config.root, 'VITE_');
      const fallback = config.command === 'serve' ? `http://localhost:${config.server.port ?? 5173}` : '';
      site = normalizeSiteUrl(env.VITE_SITE_URL, fallback);
      if (!site) {
        config.logger.warn('[seo] VITE_SITE_URL is not set; canonical and share URLs will be relative.');
      }
    },
    transformIndexHtml(html) {
      return html.replaceAll('%SITE_URL%', site);
    },
    generateBundle() {
      if (!site) return;
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(site) });
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: sitemapXml(site, new Date().toISOString().slice(0, 10)),
      });
    },
  };
}
