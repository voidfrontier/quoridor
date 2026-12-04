// Small version label in the corner, so players (and we) can tell which release is live.
// __APP_VERSION__ comes from package.json at build time (vite.config.ts); the release
// workflow bumps package.json before it builds, so this always matches the release tag.

import './version.css';

export function appVersionLabel(version: string, dev: boolean): string {
  return `v${version}${dev ? '-dev' : ''}`;
}

export function mountVersionLabel(parent: HTMLElement = document.body): HTMLElement {
  const tag = document.createElement('div');
  tag.id = 'app-version';
  tag.textContent = appVersionLabel(__APP_VERSION__, import.meta.env.DEV);
  tag.setAttribute('aria-hidden', 'true');
  parent.appendChild(tag);
  return tag;
}
