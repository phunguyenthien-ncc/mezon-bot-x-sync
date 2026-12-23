import { createHash } from 'crypto';

const EMOJI_AND_SYMBOLS = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;
const MULTI_WHITESPACE = /\s+/g;

/**
 * Normalize text before hashing: lowercase, strip emojis/variation selectors,
 * and collapse repeated whitespace so minor formatting edits still match.
 */
export function normalizeForHash(text: string): string {
  return text.toLowerCase().replace(EMOJI_AND_SYMBOLS, '').replace(MULTI_WHITESPACE, ' ').trim();
}

export function computeContentHash(text: string): string {
  const normalized = normalizeForHash(text);
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}
