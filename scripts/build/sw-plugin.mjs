// Vite plugin: turns src/sw.template.js into dist/sw.js with a per-build version
// and the full list of built files to precache, so the installed app works offline
// from the first visit and never mixes files from two different builds.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SKIP = [
  /^sw\.js$/,
  /^whatsnew\.json$/,
  /^_headers$/,
  /^_redirects$/,
  // Only crawlers and link previews need these.
  /^robots\.txt$/,
  /^sitemap\.xml$/,
  /^og-image\./,
  /\.map$/,
  /^\./,
];

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    return d.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

/** Builds the worker source. Exported for tests. */
export function buildServiceWorker(template, files, appVersion, hashOf) {
  const precache = files.filter((f) => !SKIP.some((re) => re.test(f))).sort();
  const hash = createHash('sha256');
  for (const f of precache) hash.update(f).update(hashOf(f));
  const version = `${appVersion}-${hash.digest('hex').slice(0, 10)}`;
  const urls = precache.map((f) => (f === 'index.html' ? '/' : '/' + f));
  return {
    version,
    source: template.replace('__SW_VERSION__', version).replace('__SW_PRECACHE__', JSON.stringify(urls)),
  };
}

export default function serviceWorker({ template, appVersion }) {
  let outDir = 'dist';
  return {
    name: 'qp-service-worker',
    apply: 'build',
    configResolved(cfg) {
      outDir = path.resolve(cfg.root, cfg.build.outDir);
    },
    closeBundle() {
      const files = listFiles(outDir);
      const hashOf = (f) =>
        createHash('sha256')
          .update(fs.readFileSync(path.join(outDir, f)))
          .digest('hex');
      const { version, source } = buildServiceWorker(
        fs.readFileSync(template, 'utf8'),
        files,
        appVersion,
        hashOf,
      );
      fs.writeFileSync(path.join(outDir, 'sw.js'), source);
      this.info?.(`sw.js ${version}`);
    },
  };
}
