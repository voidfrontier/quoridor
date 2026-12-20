#!/usr/bin/env node
// Prepare a release: bump the version, update CHANGELOG.md and public/whatsnew.json,
// and write the release notes. It does not commit, tag or deploy: the Release
// workflow (.github/workflows/release.yml) does that after this script succeeds.
//
// Usage: node scripts/release/release.mjs <major|minor|patch> [--dry-run] [--notes-file <path>]

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  bumpVersion,
  groupDraftMerges,
  isReleaseCommit,
  parseCommit,
  prepareChangelog,
  whatsNewItems,
} from './conventional.mjs';

const CHANGELOG = 'CHANGELOG.md';
const WHATSNEW = process.env.WHATSNEW_PATH ?? 'public/whatsnew.json';
const WHATSNEW_KEEP = 15;
const CHANGELOG_HEADER =
  '# Changelog\n\nAll notable changes to this project are documented here. ' +
  'This file is generated from [Conventional Commits](https://www.conventionalcommits.org) ' +
  'by `scripts/release/release.mjs`.\n';

const args = process.argv.slice(2);
const bump = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const notesIdx = args.indexOf('--notes-file');
const notesFile = notesIdx >= 0 ? args[notesIdx + 1] : null;

if (!['major', 'minor', 'patch'].includes(bump)) {
  console.error(
    'Usage: node scripts/release/release.mjs <major|minor|patch> [--dry-run] [--notes-file <path>]',
  );
  process.exit(1);
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function lastTag() {
  try {
    return git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*.[0-9]*.[0-9]*');
  } catch {
    return null;
  }
}

function repoUrl() {
  if (process.env.GITHUB_REPOSITORY) {
    return `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}`;
  }
  try {
    const url = git('remote', 'get-url', 'origin');
    const m = /github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/.exec(url);
    return m ? `https://github.com/${m[1]}` : null;
  } catch {
    return null;
  }
}

function readCommits(fromTag, existing) {
  const range = fromTag ? `${fromTag}..HEAD` : 'HEAD';
  const log = (...flags) => git('log', range, ...flags, '--format=%H%x1f%s%x1f%b%x1e')
    .split('\x1e')
    .map(r => r.trim())
    .filter(Boolean)
    .map(r => {
      const [hash, subject, body = ''] = r.split('\x1f');
      return { hash, subject, body };
    });
  const commits = log('--no-merges').map(parseCommit)
    .filter(c => !isReleaseCommit(c))
    .reverse(); // oldest first reads better in notes
  if (!commits.some(c => !c.conventional)) return commits;
  return groupDraftMerges(existing, commits, log('--merges', '--first-parent'), hash =>
    git('rev-list', '--no-merges', `${hash}^1..${hash}^2`).split('\n'));
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const previousTag = lastTag();
// The latest tag is the source of truth when it exists; package.json otherwise.
const baseVersion = previousTag ? previousTag.slice(1) : pkg.version;
const version = bumpVersion(baseVersion, bump);
const tag = `v${version}`;
const date = new Date().toISOString().slice(0, 10);

if (git('tag', '--list', tag)) {
  console.error(`Tag ${tag} already exists.`);
  process.exit(1);
}

const existing = existsSync(CHANGELOG) ? readFileSync(CHANGELOG, 'utf8') : CHANGELOG_HEADER;
const commits = readCommits(previousTag, existing);
if (!commits.length) {
  console.error(`No commits since ${previousTag ?? 'the start of history'}; nothing to release.`);
  process.exit(1);
}

const nonConventional = commits.filter((c) => !c.conventional);
if (nonConventional.length) {
  console.warn(
    `Note: ${nonConventional.length} commit(s) are not Conventional Commits and go under "Other Changes":`,
  );
  for (const c of nonConventional) console.warn(`  ${c.hash.slice(0, 7)} ${c.subject}`);
}

if (bump !== 'major' && commits.some((c) => c.breaking)) {
  console.warn(`Warning: there are breaking changes but the bump is "${bump}". Consider "major".`);
}

const { section, changelog } = prepareChangelog(existing, {
  version, previousTag, date, commits, repoUrl: repoUrl(),
});
const notes = section.split('\n').slice(1).join('\n').trim() + '\n';
const items = whatsNewItems(commits);

console.log(`Release ${previousTag ?? '(none)'} -> ${tag} (${bump}), ${commits.length} commit(s)\n`);
console.log(section);
console.log(`What's New for players (${items.length} item(s)):`);
for (const i of items) console.log(`  [${i.kind}] ${i.text}`);

if (dryRun) {
  console.log('\nDry run: no files changed.');
  process.exit(0);
}

// package.json + package-lock.json
execFileSync('npm', ['version', version, '--no-git-tag-version', '--allow-same-version'], {
  stdio: 'ignore',
});

writeFileSync(CHANGELOG, changelog);

// public/whatsnew.json: the client shows entries newer than the last version a player saw.
const whatsnew = existsSync(WHATSNEW)
  ? JSON.parse(readFileSync(WHATSNEW, 'utf8'))
  : { latest: null, releases: [] };
whatsnew.latest = version;
if (items.length) {
  whatsnew.releases = [
    { version, date, items },
    ...whatsnew.releases.filter((r) => r.version !== version),
  ].slice(0, WHATSNEW_KEEP);
}
mkdirSync(dirname(WHATSNEW), { recursive: true });
writeFileSync(WHATSNEW, JSON.stringify(whatsnew, null, 2) + '\n');

if (notesFile) writeFileSync(notesFile, notes);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `version=${version}\ntag=${tag}\nprevious_tag=${previousTag ?? ''}\n`,
  );
}
console.log(`\nUpdated package.json, ${CHANGELOG} and ${WHATSNEW} for ${tag}.`);
