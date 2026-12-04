import { describe, expect, it } from 'vitest';
import { appVersionLabel } from '../src/client/version';

describe('appVersionLabel', () => {
  it('prefixes the release version with v', () => {
    expect(appVersionLabel('1.2.3', false)).toBe('v1.2.3');
  });
  it('marks local dev builds', () => {
    expect(appVersionLabel('1.2.3', true)).toBe('v1.2.3-dev');
  });
});
