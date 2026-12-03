#!/usr/bin/env node
// Makes sure the D1 database named in wrangler.jsonc exists in the Cloudflare account,
// creating it if needed, and writes its id into wrangler.jsonc when the file still has
// the placeholder id. Used by the Release & Deploy workflow so nobody has to run
// `wrangler d1 create` by hand. The edited wrangler.jsonc is not committed.
//
// Needs CLOUDFLARE_API_TOKEN (with Account > D1 > Edit) and CLOUDFLARE_ACCOUNT_ID.

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const CONFIG = process.env.WRANGLER_CONFIG ?? 'wrangler.jsonc';
const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;

if (!token || !account) {
  console.error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set.');
  process.exit(1);
}

const config = readFileSync(CONFIG, 'utf8');
const name = /"database_name"\s*:\s*"([^"]+)"/.exec(config)?.[1];
if (!name) {
  console.error(`No "database_name" found in ${CONFIG}.`);
  process.exit(1);
}

async function cf(method, path, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    const errors = (json.errors ?? []).map((e) => `${e.code}: ${e.message}`).join('; ');
    throw new Error(`Cloudflare API ${method} ${path} failed (${res.status}) ${errors}`);
  }
  return json.result;
}

let db = (await cf('GET', `/d1/database?name=${encodeURIComponent(name)}&per_page=100`)).find(
  (d) => d.name === name,
);
if (db) {
  console.log(`D1 database "${name}" found: ${db.uuid}`);
} else {
  db = await cf('POST', '/d1/database', { name });
  console.log(`D1 database "${name}" created: ${db.uuid}`);
}

if (config.includes(PLACEHOLDER)) {
  writeFileSync(CONFIG, config.replace(PLACEHOLDER, db.uuid));
  console.log(`Wrote the database id into ${CONFIG} for this deploy.`);
} else if (!config.includes(db.uuid)) {
  console.warn(`::warning::${CONFIG} has a different database_id than the "${name}" database (${db.uuid}).`);
}

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `database_id=${db.uuid}\n`);
