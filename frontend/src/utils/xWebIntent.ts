export const X_WEB_INTENT_BASE_URL = 'https://x.com/intent/tweet';
export const X_MAX_CHAR_COUNT = 280;

export function countPostCharacters(text: string): number {
  return Array.from(text).length;
}

export interface BuildXWebIntentOptions {
  text: string;
  includeUrl?: boolean;
  customUrl?: string | null;
}

export function countTotalXCharacters({
  text,
  includeUrl = false,
  customUrl = null,
}: BuildXWebIntentOptions): number {
  const textLen = countPostCharacters(text);
  const trimmedUrl = customUrl?.trim() ?? '';
  if (!includeUrl || trimmedUrl.length === 0) {
    return textLen;
  }
  const separator = text.trim().length > 0 ? 1 : 0;
  return textLen + separator + countPostCharacters(trimmedUrl);
}

export function buildXWebIntentUrl({
  text,
  includeUrl = false,
  customUrl = null,
}: BuildXWebIntentOptions): string {
  const params = new URLSearchParams();

  if (text.trim().length > 0) {
    params.set('text', text);
  }

  const trimmedUrl = customUrl?.trim() ?? '';
  if (includeUrl && trimmedUrl.length > 0) {
    params.set('url', trimmedUrl);
  }

  const query = params.toString();
  return query ? `${X_WEB_INTENT_BASE_URL}?${query}` : X_WEB_INTENT_BASE_URL;
}

export function openXWebIntent(options: BuildXWebIntentOptions): string {
  const intentUrl = buildXWebIntentUrl(options);
  window.open(intentUrl, '_blank', 'noopener,noreferrer');
  return intentUrl;
}
