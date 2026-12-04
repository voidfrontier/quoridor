import { describe, expect, it } from 'vitest';
import { buildServiceWorker } from '../scripts/build/sw-plugin.mjs';

const TEMPLATE = "const VERSION = '__SW_VERSION__';\nconst PRECACHE = __SW_PRECACHE__;";
const files = [
  'index.html',
  'assets/main-abc.js',
  'assets/main-abc.css',
  'sw.js',
  'whatsnew.json',
  '_headers',
  'icon.svg',
];

type Built = { version: string; source: string };
const build = (f: string[], v: string, hash: (f: string) => string): Built =>
  buildServiceWorker(TEMPLATE, f, v, hash);

describe('service worker build', () => {
  it('precaches the built app but never live or self files', () => {
    const { source } = build(files, '1.2.3', () => 'x');
    const list = JSON.parse(source.split('PRECACHE = ')[1].replace(/;$/, '')) as string[];
    expect(list).toEqual(['/assets/main-abc.css', '/assets/main-abc.js', '/icon.svg', '/']);
  });

  it('gets a new version whenever any file changes, so phones pick up every release', () => {
    const a = build(files, '1.2.3', () => 'x').version;
    const b = build(files, '1.2.3', (f) => (f === 'index.html' ? 'y' : 'x')).version;
    expect(a).toMatch(/^1\.2\.3-[0-9a-f]{10}$/);
    expect(b).not.toBe(a);
    expect(build(files, '1.2.3', () => 'x').version).toBe(a);
  });
});
