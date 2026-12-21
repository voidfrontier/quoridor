import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const doc = readFileSync('docs/cloudflare-waf.md', 'utf8');
const [paths, methods] = [...doc.matchAll(/```\s*([^]*?)```/g)].map((m) => m[1].trim().replace(/\s+/g, ' '));
const table = new Map();
for (const row of doc.split('\n').filter((line) => line.startsWith('| `/'))) {
  const [, routes, verbs] = row.split('|');
  for (const [, path] of routes.matchAll(/`([^`]+)`/g)) table.set(path, verbs.trim().split(' (')[0]);
}

// Read syntax nodes so comments and example URLs cannot register fake endpoints.
// Keep the optional WebSocket suffix as a separate route in the inventory.
function apiRoutes(source) {
  const routes = new Set();
  function visit(node) {
    if (ts.isStringLiteralLike(node) && node.text.startsWith('/api/') && node.text !== '/api/') {
      routes.add(node.text);
    }
    if (ts.isRegularExpressionLiteral(node)) {
      const pattern = node.text.replaceAll('\\/', '/');
      if (pattern.startsWith('/^/api/')) {
        const route = pattern
          .slice(2)
          .replace(/\$\/[a-z]*$/, '')
          .replace(/\(\[[^\]]+\](?:\+|\{\d+\})\)/g, '{}');
        if (route.endsWith('(/ws)?')) {
          const base = route.slice(0, -6);
          routes.add(base);
          routes.add(base + '/ws');
        } else routes.add(route);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile('worker.ts', source, ts.ScriptTarget.Latest));
  return routes;
}

const documented = [...table.keys()].map((path) => path.replace(/\{\w+\}/g, '{}'));
function missing(source) {
  return [...apiRoutes(source)].filter(
    (route) => !documented.some((path) => (route.endsWith('/') ? path.startsWith(route) : path === route)),
  );
}

it('documents Worker API literals and route patterns, including delegated handlers', () => {
  for (const file of readdirSync('src/server', { recursive: true }).filter((f) => f.endsWith('.ts'))) {
    expect(missing(readFileSync('src/server/' + file, 'utf8')), file + ' needs a WAF table entry').toEqual(
      [],
    );
  }
});

it('flags undocumented endpoints even under an existing allowed prefix', () => {
  expect(missing(String.raw`if (p === '/api/new') return p.match(/^\/api\/rooms\/([A-Z]+)\/new$/);`)).toEqual(
    ['/api/new', '/api/rooms/{}/new'],
  );
});

it('documents files served from public and generated entry points', () => {
  for (const file of readdirSync('public', { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || file.name === '_headers') continue;
    const path = relative(resolve('public'), resolve(file.parentPath, file.name)).replaceAll('\\', '/');
    if (!path.startsWith('assets/')) expect(table.has('/' + path), path).toBe(true);
  }
  for (const path of ['/', '/index.html', '/sw.js', '/robots.txt', '/sitemap.xml', '/assets/*'])
    expect(table.get(path)).toBe('GET');
});

it('keeps the path block rule scoped to the host and listed paths and prefixes', () => {
  const exact = [],
    prefixes = new Set();
  for (const path of table.keys()) {
    const prefix = path.split(/[{*]/)[0];
    if (prefix === path) exact.push('"' + path + '"');
    else prefixes.add(prefix);
  }
  const clauses = [...prefixes].map((p) => 'or starts_with(http.request.uri.path, "' + p + '")');
  expect(paths).toBe(
    '(http.host eq "sekat.gsphomelab.org" and not ( http.request.uri.path in {' +
      exact.join(' ') +
      '} ' +
      clauses.join(' ') +
      ' ))',
  );
});

it('limits writes to room creation, presence, badge sessions, tournaments and community items', () => {
  expect([...table].filter(([path, verbs]) => path.startsWith('/api/') && verbs !== 'GET')).toEqual([
    ['/api/rooms', 'POST'],
    ['/api/presence', 'GET, POST'],
    ['/api/achievements', 'GET, POST'],
    ['/api/cups', 'GET, POST'],
    ['/api/cups/{id}', 'GET, POST'],
    ['/api/community/{id}', 'GET, PUT, DELETE'],
  ]);
  expect(methods).toBe(
    `(http.host eq "sekat.gsphomelab.org" and (
    not http.request.method in {"GET" "HEAD" "POST" "PUT" "DELETE"}
    or (http.request.method eq "POST" and not http.request.uri.path in {"/api/rooms" "/api/presence" "/api/achievements" "/api/cups"} and not starts_with(http.request.uri.path, "/api/cups/"))
    or (http.request.method in {"PUT" "DELETE"} and not starts_with(http.request.uri.path, "/api/community/"))
  ))`.replace(/\s+/g, ' '),
  );
});
