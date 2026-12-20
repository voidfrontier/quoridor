// Parsing and formatting helpers for conventional commits.
// No dependencies, so it runs in CI before (or without) `npm ci`.

const HEADER_RE = /^(?<type>[a-zA-Z]+)(?:\((?<scope>[^)]*)\))?(?<bang>!)?:\s*(?<subject>.+)$/;

/** Sections shown in CHANGELOG.md, in order. Types not listed go under "Other changes". */
export const CHANGELOG_SECTIONS = [
  { types: ['feat'], title: 'Features' },
  { types: ['fix'], title: 'Bug Fixes' },
  { types: ['perf'], title: 'Performance' },
  { types: ['refactor', 'style'], title: 'Refactoring' },
  { types: ['docs'], title: 'Documentation' },
];

/** Types that are hidden from the changelog completely. */
const HIDDEN_TYPES = new Set(['chore', 'ci', 'build', 'test']);

/** Commit types that reach players in the in-game "What's New". */
const WHATSNEW_KIND = { feat: 'new', fix: 'fix', perf: 'improved' };

/**
 * Parse one commit.
 * @param {{hash: string, subject: string, body: string}} raw
 */
export function parseCommit({ hash, subject, body = '' }) {
  const m = HEADER_RE.exec(subject.trim());
  const trailers = parseTrailers(body);
  const breakingNote = /^BREAKING[ -]CHANGE:\s*(.+)$/m.exec(body)?.[1]?.trim();
  if (!m) {
    return {
      hash,
      type: 'other',
      scope: null,
      subject: subject.trim(),
      breaking: false,
      breakingNote: null,
      trailers,
      conventional: false,
    };
  }
  const { type, scope, bang, subject: text } = m.groups;
  return {
    hash,
    type: type.toLowerCase(),
    scope: scope || null,
    subject: text.trim(),
    breaking: Boolean(bang) || Boolean(breakingNote),
    breakingNote: breakingNote ?? null,
    trailers,
    conventional: true,
  };
}

/** Reads `Key: value` trailer lines anywhere in the body (case-insensitive keys). */
function parseTrailers(body) {
  const out = {};
  for (const line of body.split('\n')) {
    const t = /^([A-Za-z][A-Za-z-]*):\s*(.+)$/.exec(line.trim());
    if (t) out[t[1].toLowerCase()] = t[2].trim();
  }
  return out;
}

export function isReleaseCommit(c) {
  return c.type === 'chore' && c.scope === 'release';
}

export function bumpVersion(version, bump) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) throw new Error(`Not a semver version: ${version}`);
  let [major, minor, patch] = m.slice(1).map(Number);
  if (bump === 'major') [major, minor, patch] = [major + 1, 0, 0];
  else if (bump === 'minor') [minor, patch] = [minor + 1, 0];
  else if (bump === 'patch') patch += 1;
  else throw new Error(`Unknown bump "${bump}" (use major, minor or patch)`);
  return `${major}.${minor}.${patch}`;
}

/**
 * Markdown section for one release.
 * @param {{version: string, previousTag: string|null, date: string, commits: ReturnType<typeof parseCommit>[], repoUrl: string|null}} o
 */
export function renderChangelogSection({ version, previousTag, date, commits, repoUrl }, overrides = new Map()) {
  const tag = `v${version}`;
  const title = repoUrl && previousTag ? `[${version}](${repoUrl}/compare/${previousTag}...${tag})` : version;
  const lines = [`## ${title} (${date})`, ''];

  const line = (c) => {
    const scope = c.scope ? `**${c.scope}:** ` : '';
    const short = c.hash.slice(0, 7);
    const link = repoUrl ? `([${short}](${repoUrl}/commit/${c.hash}))` : `(${short})`;
    return `- ${scope}${c.subject} ${link}`;
  };

  const breaking = commits.filter((c) => c.breaking);
  if (breaking.length) {
    lines.push('### ⚠ Breaking Changes', '');
    for (const c of breaking)
      lines.push(c.breakingNote ? `- ${c.scope ? `**${c.scope}:** ` : ''}${c.breakingNote}` : line(c));
    lines.push('');
  }

  const listed = new Set();
  for (const s of CHANGELOG_SECTIONS) {
    const items = commits.filter((c) => s.types.includes(c.type));
    if (!items.length) continue;
    lines.push(`### ${s.title}`, '');
    for (const c of items) {
      lines.push(overrides.get(c.hash) ?? line(c));
      listed.add(c);
    }
    lines.push('');
  }

  const other = commits.filter((c) => !listed.has(c) && !HIDDEN_TYPES.has(c.type));
  if (other.length) {
    lines.push('### Other Changes', '');
    for (const c of other) lines.push(overrides.get(c.hash) ?? line(c));
    lines.push('');
  }

  if (lines.length === 2) lines.push('_Maintenance release._', '');
  return lines.join('\n');
}

// GitHub merge commits keep the PR title in the first line of the body.
// Only group an explicitly linked PR whose individual subjects have no release metadata.
export function groupDraftMerges(existing, commits, merges, membersOf) {
  const draft = existing.replaceAll('\r\n', '\n').split(/^## /m)[1];
  if (!/^(?:Unreleased|\[Unreleased\])[ \t]*\n/i.test(draft ?? '')) return commits;
  for (const { hash, subject, body } of merges) {
    const pr = /^Merge pull request #(\d+) from /.exec(subject)?.[1];
    if (!pr) continue;
    const line = draft.split('\n').find(l => l.startsWith('- ') && l.includes(`/pull/${pr})`));
    const sha = line && /\/commit\/([a-f0-9]{40})\)/.exec(line)?.[1];
    if (!sha || !commits.some(c => c.hash === sha && !c.conventional)) continue;
    const [title, ...rest] = body.trim().split('\n');
    const entry = parseCommit({ hash: sha, subject: title, body: rest.join('\n') });
    if (!Object.hasOwn(WHATSNEW_KIND, entry.type)) continue;
    const members = new Set(membersOf(hash));
    const group = commits.filter(c => members.has(c.hash));
    if (!members.has(sha) || group.length !== members.size ||
        group.some(c => c.conventional || c.trailers['whats-new'])) continue;
    commits = commits.filter(c => c.hash === sha || !members.has(c.hash)).map(c => c.hash === sha ? entry : c);
  }
  return commits;
}

// A single-line Unreleased bullet can replace the generated entry for its
// linked commit. Keep unrelated drafts and all previously released notes.
export function prepareChangelog(existing, options) {
  const text = existing.replaceAll('\r\n', '\n');
  const start = text.search(/^## /m);
  const header = start < 0 ? text.trimEnd() + '\n\n' : text.slice(0, start);
  const history = start < 0 ? [] : text.slice(start).split(/(?=^## )/m);
  const overrides = new Map();
  let drafts = '';
  if (/^## (?:Unreleased|\[Unreleased\])[ \t]*(?:\n|$)/i.test(history[0] ?? '')) {
    const visible = options.commits.filter(c => !HIDDEN_TYPES.has(c.type));
    const blocks = history.shift().split(/(?=^### )/m);
    const remaining = [];
    for (const block of blocks) {
      const lines = block.split('\n').filter(line => {
        if (!line.startsWith('- ')) return true;
        const sha = /\/commit\/([a-f0-9]{40})\)/.exec(line)?.[1];
        const pr = /\/pull\/(\d+)\)/.exec(line)?.[1];
        // A squash merge replaces the original SHA but keeps the PR number.
        const commit = visible.find(c => c.hash === sha)
          ?? (pr && visible.find(c => c.subject.endsWith(`(#${pr})`)));
        if (!commit) return true;
        if (overrides.has(commit.hash)) return overrides.get(commit.hash) !== line;
        overrides.set(commit.hash, line);
        return false;
      });
      const kept = lines.join('\n').trimEnd();
      if (!/^### [^\n]+$/.test(kept)) remaining.push(kept);
    }
    if (remaining.length > 1 || remaining[0].includes('\n')) {
      drafts = remaining.join('\n\n') + '\n\n';
    }
  }
  const section = renderChangelogSection(options, overrides);
  const changelog = header + drafts + section + '\n' + history.join('');
  return { section, changelog: changelog.trimEnd() + '\n' };
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Player-facing notes. Only feat/fix/perf commits are shown, in plain English.
 * A commit body can override the text with `Whats-New: <text for players>`
 * or hide the commit with `Whats-New: skip`. Commits of any type with a
 * `Whats-New:` trailer are included.
 */
export function whatsNewItems(commits) {
  const items = [];
  for (const c of commits) {
    const override = c.trailers['whats-new'];
    if (override && /^(skip|none|no)$/i.test(override)) continue;
    const kind = WHATSNEW_KIND[c.type] ?? (override ? 'improved' : null);
    if (!kind) continue;
    const text = capitalize((override ?? c.subject).replace(/\s*\(#\d+\)$/, '').replace(/\.$/, ''));
    items.push({ kind, text });
  }
  const order = { new: 0, improved: 1, fix: 2 };
  return items.sort((a, b) => order[a.kind] - order[b.kind]);
}
