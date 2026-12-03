import { describe, expect, it } from 'vitest';
import {
  bumpVersion,
  parseCommit,
  renderChangelogSection,
  whatsNewItems,
} from '../scripts/release/conventional.mjs';

const c = (subject, body = '', hash = 'abcdef1234567890') => parseCommit({ hash, subject, body });

describe('release: conventional commits', () => {
  it('bumps semver', () => {
    expect(bumpVersion('1.2.3', 'patch')).toBe('1.2.4');
    expect(bumpVersion('1.2.3', 'minor')).toBe('1.3.0');
    expect(bumpVersion('1.2.3', 'major')).toBe('2.0.0');
    expect(() => bumpVersion('1.2.3', 'huge')).toThrow();
  });

  it('parses type, scope and breaking markers', () => {
    expect(c('feat(bot): smarter walls')).toMatchObject({ type: 'feat', scope: 'bot', breaking: false });
    expect(c('fix!: reset ratings')).toMatchObject({ type: 'fix', breaking: true });
    expect(c('refactor: x', 'BREAKING CHANGE: new protocol')).toMatchObject({
      breaking: true,
      breakingNote: 'new protocol',
    });
    expect(c('Random message')).toMatchObject({ type: 'other', conventional: false });
  });

  it('groups the changelog by section and hides chores', () => {
    const md = renderChangelogSection({
      version: '1.1.0',
      previousTag: 'v1.0.0',
      date: '2026-12-03',
      repoUrl: 'https://github.com/o/r',
      commits: [c('feat: emotes'), c('fix(board): flicker'), c('chore: bump deps'), c('Tweak')],
    });
    expect(md).toContain('## [1.1.0](https://github.com/o/r/compare/v1.0.0...v1.1.0) (2026-12-03)');
    expect(md).toContain(
      '### Features\n\n- emotes ([abcdef1](https://github.com/o/r/commit/abcdef1234567890))',
    );
    expect(md).toContain('- **board:** flicker');
    expect(md).toContain('### Other Changes\n\n- Tweak');
    expect(md).not.toContain('bump deps');
  });

  it('builds player-facing notes with Whats-New overrides', () => {
    const items = whatsNewItems([
      c('fix(net): retry ws handshake', 'Whats-New: Reconnecting after a network drop is faster'),
      c('feat: quick emotes (#12)'),
      c('feat: internal flag', 'Whats-New: skip'),
      c('refactor: tidy'),
      c('chore: tune bot', 'Whats-New: Hard bot is a bit smarter.'),
    ]);
    expect(items).toEqual([
      { kind: 'new', text: 'Quick emotes' },
      { kind: 'improved', text: 'Hard bot is a bit smarter' },
      { kind: 'fix', text: 'Reconnecting after a network drop is faster' },
    ]);
  });
});
