import { describe, expect, it } from 'vitest';
import { compareVersions, hasUnseen, unseenReleases } from '../src/client/whatsnew';

const data = {
  latest: '0.3.0',
  releases: [
    { version: '0.3.0', date: '2026-12-10', items: [{ kind: 'new' as const, text: 'Emotes' }] },
    { version: '0.2.1', date: '2026-12-08', items: [] },
    { version: '0.2.0', date: '2026-12-05', items: [{ kind: 'fix' as const, text: 'Walls' }] },
  ],
};

describe('whatsnew', () => {
  it('compares versions numerically', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.2.3', '1.3.0')).toBeLessThan(0);
  });

  it('lists only releases newer than the last seen one, skipping empty ones', () => {
    expect(unseenReleases(data, '0.1.0').map((r) => r.version)).toEqual(['0.3.0', '0.2.0']);
    expect(unseenReleases(data, '0.2.0').map((r) => r.version)).toEqual(['0.3.0']);
    expect(unseenReleases(data, '0.3.0')).toEqual([]);
  });

  it('shows nothing to first-time players', () => {
    expect(unseenReleases(data, null)).toEqual([]);
  });

  it('flags the menu button only when a newer release is unseen', () => {
    expect(hasUnseen(data, '0.2.0')).toBe(true);
    expect(hasUnseen(data, '0.3.0')).toBe(false);
    expect(hasUnseen(data, null)).toBe(false);
    expect(hasUnseen({ latest: null, releases: [] }, '0.1.0')).toBe(false);
    expect(hasUnseen(null, '0.1.0')).toBe(false);
  });
});

describe('openWhatsNew without notes to show', () => {
  it('reports offline when whatsnew.json cannot load, then empty when there are no releases', async () => {
    const { openWhatsNew } = await import('../src/client/whatsnew');
    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
      expect(await openWhatsNew('menu')).toBe('offline');
      // A failed load is not cached, so the next tap tries again.
      globalThis.fetch = (async () => new Response(JSON.stringify({ latest: null, releases: [] }))) as typeof fetch;
      expect(await openWhatsNew('menu')).toBe('empty');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
