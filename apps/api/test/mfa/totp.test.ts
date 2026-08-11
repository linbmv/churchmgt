import { describe, expect, it } from 'vitest';

import {
  base32Decode,
  base32Encode,
  buildOtpauthUrl,
  generateTotpSecret,
  totpCode,
  verifyTotpCode,
} from '../../src/modules/identity/totp';

// RFC 6238 Appendix B test secret (ASCII "12345678901234567890").
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('base32 codec', () => {
  it('encodes the RFC 6238 secret', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('round-trips random secrets', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/u);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
  });

  it('rejects invalid base32 characters', () => {
    expect(() => base32Decode('not!valid')).toThrow('Invalid base32 secret');
  });
});

describe('totpCode', () => {
  it.each([
    [59_000, '94287082'],
    [1_111_111_109_000, '07081804'],
    [1_111_111_111_000, '14050471'],
    [1_234_567_890_000, '89005924'],
    [2_000_000_000_000, '69279037'],
  ])('matches RFC 6238 SHA-1 vector at %d ms', (timestampMs, expected) => {
    // RFC vectors are 8 digits; our implementation emits the last 6.
    expect(totpCode(RFC_SECRET, timestampMs)).toBe(expected.slice(-6));
  });
});

describe('verifyTotpCode', () => {
  const now = 1_700_000_000_000;

  it('accepts the current window code', () => {
    expect(verifyTotpCode(RFC_SECRET, totpCode(RFC_SECRET, now), now)).toBe(true);
  });

  it('accepts codes drifted by one window either side', () => {
    expect(verifyTotpCode(RFC_SECRET, totpCode(RFC_SECRET, now, -1), now)).toBe(true);
    expect(verifyTotpCode(RFC_SECRET, totpCode(RFC_SECRET, now, 1), now)).toBe(true);
  });

  it('rejects codes drifted by two windows', () => {
    expect(verifyTotpCode(RFC_SECRET, totpCode(RFC_SECRET, now, -2), now)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET, totpCode(RFC_SECRET, now, 2), now)).toBe(false);
  });

  it('rejects malformed codes', () => {
    expect(verifyTotpCode(RFC_SECRET, '12345', now)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET, 'abcdef', now)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET, '', now)).toBe(false);
  });
});

describe('buildOtpauthUrl', () => {
  it('builds a scannable otpauth URI', () => {
    const url = buildOtpauthUrl('ABC234', '88989678');

    expect(url.startsWith('otpauth://totp/PACAMS:88989678?')).toBe(true);
    expect(url).toContain('secret=ABC234');
    expect(url).toContain('issuer=PACAMS');
    expect(url).toContain('algorithm=SHA1');
    expect(url).toContain('digits=6');
    expect(url).toContain('period=30');
  });
});
