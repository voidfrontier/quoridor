// Run the real multiplayer smoke suite against a disposable local Worker.
// Usage: npm run test:e2e:local -- [--skip-build] [--slow|--wardrobe|--badges]
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const flags = process.argv.slice(2);
const scenarios = flags.filter(arg => arg !== '--skip-build');
if (flags.some(arg => !['--skip-build', '--slow', '--wardrobe', '--badges'].includes(arg))
  || scenarios.length > 1) {
  console.error('Usage: npm run test:e2e:local -- [--skip-build] [--slow|--wardrobe|--badges]');
  process.exit(1);
}

const windows = process.platform === 'win32';
const wrangler = resolve('node_modules/wrangler/bin/wrangler.js');
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', VITE_POSTHOG_KEY: '' };
// No cloud credentials are needed for this local-only session.
for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CF_API_TOKEN', 'CF_API_KEY']) delete env[name];

function start(args) {
  const child = spawn(process.execPath, args, { env, stdio: 'inherit', detached: !windows });
  let finished = false;
  const result = new Promise(resolve => {
    child.once('error', error => { finished = true; resolve({ error }); });
    child.once('exit', (code, signal) => { finished = true; resolve({ code, signal }); });
  });
  return { child, result, get finished() { return finished; } };
}

function killTree(job, signal = 'SIGTERM') {
  if (!job || !job.child.pid) return;
  if (windows) {
    if (job.finished) return;
    spawnSync('taskkill.exe', ['/pid', String(job.child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    // The process group includes Wrangler's local workerd descendants.
    try { process.kill(-job.child.pid, signal); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
}

async function stop(job) {
  if (!job) return;
  killTree(job);
  await Promise.race([job.result, delay(3000)]);
  if (!windows) killTree(job, 'SIGKILL');
}

let active;
let worker;
let interrupted = false;
const interrupt = () => {
  interrupted = true;
  if (active) killTree(active);
  if (worker) killTree(worker);
};
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);

async function run(args) {
  if (interrupted) throw new Error('Interrupted');
  const job = start(args);
  active = job;
  const result = await job.result;
  active = undefined;
  if (result.error) throw result.error;
  if (result.code !== 0 || interrupted) {
    throw new Error(`Command failed: ${args.join(' ')} (${result.code ?? result.signal ?? 'interrupted'})`);
  }
}

async function freePort() {
  const server = createServer();
  await new Promise((ok, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', ok);
  });
  const port = server.address().port;
  await new Promise((ok, reject) => server.close(error => error ? reject(error) : ok()));
  return port;
}

async function waitForHealth(base, job) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (interrupted) throw new Error('Interrupted');
    if (job.finished) throw new Error('Wrangler exited before readiness');
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).ok === true) return;
    } catch {
      // Wrangler may still be starting.
    }
    await delay(500);
  }
  throw new Error('Local Worker did not become healthy within 90 seconds');
}

let state;
try {
  if (!flags.includes('--skip-build')) {
    if (!process.env.npm_execpath) throw new Error('Use npm run test:e2e:local');
    await run([process.env.npm_execpath, 'run', 'build']);
  }
  state = await mkdtemp(join(tmpdir(), 'quoridor-e2e-'));
  await run([wrangler, 'd1', 'migrations', 'apply', 'quoridor', '--local', '--persist-to', state]);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  worker = start([wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', String(port),
    '--persist-to', state]);
  await waitForHealth(base, worker);
  await run([resolve('scripts/e2e-server.mjs'), base, ...scenarios]);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    await stop(active);
    await stop(worker);
  } finally {
    if (state) await rm(state, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
  }
}
