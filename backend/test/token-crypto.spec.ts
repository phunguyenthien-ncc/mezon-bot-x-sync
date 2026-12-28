import { decryptToken, encryptToken, isEncryptedToken } from '../src/common/token-crypto';

describe('token-crypto (AES-256-GCM)', () => {
  const secret = 'my-super-secret-encryption-key-32';

  it('encrypts and decrypts token round-trip with random IV', () => {
    const plain = 'EAAGm0PX4ZCpsBA...test-token';
    const enc1 = encryptToken(plain, secret);
    const enc2 = encryptToken(plain, secret);

    expect(isEncryptedToken(enc1)).toBe(true);
    expect(enc1).not.toBe(plain);
    expect(enc1).not.toBe(enc2);
    expect(decryptToken(enc1, secret)).toBe(plain);
    expect(decryptToken(enc2, secret)).toBe(plain);
  });

  it('returns plain text when encryption key is omitted and decrypts legacy plain tokens', () => {
    const plain = 'legacy-plain-token';
    expect(encryptToken(plain, null)).toBe(plain);
    expect(isEncryptedToken(plain)).toBe(false);
    expect(decryptToken(plain, secret)).toBe(plain);
  });

  it('throws when decrypting encrypted token with wrong key or missing key', () => {
    const encrypted = encryptToken('secret-token', secret);
    expect(() => decryptToken(encrypted, null)).toThrow();
    expect(() => decryptToken(encrypted, 'wrong-encryption-key-123456')).toThrow();
  });
});
