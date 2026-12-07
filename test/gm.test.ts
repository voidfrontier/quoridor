import { describe, expect, it } from 'vitest';
import { isGmSecret } from '../src/shared/gm';

describe('GM secret', () => {
  it('accepts base64 of the phrase', async () => {
    expect(await isGmSecret(btoa('easter egg gm nih bos'))).toBe(true);
  });
  it('rejects anything else', async () => {
    expect(await isGmSecret('easter egg gm nih bos')).toBe(false);
    expect(await isGmSecret('')).toBe(false);
    expect(await isGmSecret(null)).toBe(false);
    expect(await isGmSecret('x'.repeat(500))).toBe(false);
  });
});
