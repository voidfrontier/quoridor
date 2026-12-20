import { describe, expect, it } from 'vitest';
import {
  bumpVersion,
  groupDraftMerges,
  parseCommit,
  prepareChangelog,
  renderChangelogSection,
  whatsNewItems,
} from '../scripts/release/conventional.mjs';

const c = (subject, body = '', hash = 'abcdef1234567890') => parseCommit({ hash, subject, body });

describe('release: Unreleased notes', () => {
  const hash = 'a'.repeat(40);
  const bullet = `- **Match Replay** ([#37](https://github.com/o/r/pull/37), [commit](https://github.com/o/r/commit/${hash}))`;
  const old = '## 1.8.2\n\n- Earlier feature\n';
  const pending = `# Changelog\n\n## Unreleased\n\n### Features\n\n${bullet}\n\n`;
  const options = {
    version: '1.9.0', previousTag: 'v1.8.2', date: '2026-12-19', repoUrl: null,
    commits: [c('feat: original subject', '', hash), c('fix: keep other commits')],
  };

  it('uses the curated bullet once in both outputs and preserves previous releases', () => {
    const { section, changelog } = prepareChangelog(pending + old, options);
    expect(section).toContain(bullet);
    expect(section).toContain('keep other commits');
    expect(section).not.toContain('original subject');
    expect(changelog).toBe(`# Changelog\n\n${section}\n${old}`);
    expect(changelog.match(/Match Replay/g)).toHaveLength(1);
  });

  it('preserves unrelated drafts above the version and removes empty categories', () => {
    const input = pending + '### Bug Fixes\n\n- Pending fix\n\n' + old;
    const { section, changelog } = prepareChangelog(input.replaceAll('\n', '\r\n'), options);
    expect(changelog).toBe(`# Changelog\n\n## Unreleased\n\n### Bug Fixes\n\n- Pending fix\n\n${section}\n${old}`);
  });

  it('matches a squash commit by PR number when the SHA changes', () => {
    const { changelog } = prepareChangelog(pending, { ...options, commits: [c('feat: new subject (#37)')] });
    expect(changelog).toContain(bullet);
    expect(changelog).not.toMatch(/Unreleased|new subject/);
  });

  const merge = { hash: 'merge', subject: 'Merge pull request #37 from o/topic', body: 'feat(replay): watch a match' };
  const group = [c('First change', '', hash), c('Second change', '', 'other')];

  it('uses the merged PR title for players and one curated feature for the linked commits', () => {
    const commits = groupDraftMerges(pending + old, [...group, c('fix: unrelated')], [merge], () => [hash, 'other']);
    const { section, changelog } = prepareChangelog(pending + old, { ...options, commits });
    expect(section).toContain(`### Features\n\n${bullet}`);
    expect(changelog).not.toMatch(/Unreleased|Other Changes|Second change/);
    expect(whatsNewItems(commits)).toEqual([
      { kind: 'new', text: 'Watch a match' },
      { kind: 'fix', text: 'Unrelated' },
    ]);
  });

  it('keeps unrelated commits, explicit trailers and conventional subjects intact', () => {
    const members = () => [hash, 'other'];
    for (const input of [old, pending.replace('/37)', '/370)'), old + pending]) {
      expect(groupDraftMerges(input, group, [merge], members)).toEqual(group);
    }
    expect(groupDraftMerges(pending, group, [merge], () => ['other'])).toEqual(group);
    for (const extra of [c('fix: important', '', 'other'), c('Change', 'Whats-New: skip', 'other')]) {
      const mixed = [group[0], extra];
      expect(groupDraftMerges(pending, mixed, [merge], members)).toEqual(mixed);
    }
  });

  it('keeps unmatched notes and supports a later release without Unreleased', () => {
    const next = { ...options, version: '2.0.0', commits: [c('feat: another change (#370)')] };
    expect(prepareChangelog(pending, next).changelog).toContain(pending);
    const first = prepareChangelog(pending + old, options).changelog;
    expect(prepareChangelog(first, next).changelog.match(/Match Replay/g)).toHaveLength(1);
  });
});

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
