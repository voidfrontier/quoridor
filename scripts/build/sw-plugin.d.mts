import type { Plugin } from 'vite';

export function buildServiceWorker(
  template: string,
  files: string[],
  appVersion: string,
  hashOf: (file: string) => string,
): { version: string; source: string };

export default function serviceWorker(opts: { template: string; appVersion: string }): Plugin;
