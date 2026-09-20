import { describe, expect, it } from 'vitest';
import { hmacListingFingerprint } from './fingerprints.js';

describe('listing fingerprint privacy', () => {
  it('separates address, content, and unit fingerprint domains', () => {
    const pepper = 'test-pepper-for-domain-separation';
    const value = 'prem nagar|dehradun|248007';

    expect(hmacListingFingerprint('address', value, pepper)).not.toBe(
      hmacListingFingerprint('content', value, pepper),
    );
    expect(hmacListingFingerprint('content', value, pepper)).not.toBe(
      hmacListingFingerprint('unit', value, pepper),
    );
  });

  it('uses the configured pepper as HMAC key material', () => {
    const value = 'prem nagar|dehradun|248007';

    expect(hmacListingFingerprint('address', value, 'pepper-one')).not.toBe(
      hmacListingFingerprint('address', value, 'pepper-two'),
    );
  });
});
