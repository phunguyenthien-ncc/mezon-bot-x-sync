import { computeContentHash, normalizeForHash } from '../src/common/text-hash';

describe('text-hash', () => {
  it('normalizes case, emojis, and repeated whitespace', () => {
    const a = '  🚀  Hello   Mezon   World! 🎉 ';
    const b = 'hello mezon world!';
    expect(normalizeForHash(a)).toBe(b);
    expect(computeContentHash(a)).toBe(computeContentHash(b));
  });

  it('produces different hashes for different texts', () => {
    expect(computeContentHash('Bài viết số 1')).not.toBe(computeContentHash('Bài viết số 2'));
  });
});
