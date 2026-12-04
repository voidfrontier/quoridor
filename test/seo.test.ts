import { describe, expect, it } from 'vitest';
import { normalizeSiteUrl, robotsTxt, sitemapXml } from '../scripts/seo/vite-plugin-seo';

describe('seo helpers', () => {
  it('normalizes the site url', () => {
    expect(normalizeSiteUrl('https://example.com/ ', '')).toBe('https://example.com');
    expect(normalizeSiteUrl('', 'http://localhost:5173')).toBe('http://localhost:5173');
    expect(normalizeSiteUrl(undefined, '')).toBe('');
  });

  it('points robots.txt at the sitemap and keeps crawlers out of the API', () => {
    const txt = robotsTxt('https://example.com');
    expect(txt).toContain('Sitemap: https://example.com/sitemap.xml');
    expect(txt).toContain('Disallow: /api/');
  });

  it('lists the home page in the sitemap', () => {
    expect(sitemapXml('https://example.com', '2026-12-04')).toContain(
      '<loc>https://example.com/</loc><lastmod>2026-12-04</lastmod>',
    );
  });
});
