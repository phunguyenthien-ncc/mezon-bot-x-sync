export const X_WEB_INTENT_BASE_URL = 'https://x.com/intent/tweet';
export const X_MAX_CHAR_COUNT = 280;
export const DEFAULT_CLAN_INVITE_URL = 'https://mzlk.me/jA9lQB1y';
export const DEFAULT_CLAN_INVITE_PREFIX =
  'Tham gia cộng đồng để khám phá thêm nhiều địa điểm ăn uống, vui chơi do người bản địa chia sẻ:';

export function countPostCharacters(text: string): number {
  return Array.from(text).length;
}

export interface BuildXWebIntentOptions {
  text: string;
  includeUrl?: boolean;
  customUrl?: string | null;
  includeClanInvite?: boolean;
  clanInviteUrl?: string | null;
  clanInvitePrefix?: string | null;
}

export interface ResolvedXWebIntentParts {
  text: string;
  url: string | null;
}

export function formatClanInviteLine(
  clanInviteUrl?: string | null,
  clanInvitePrefix?: string | null,
): string {
  const trimmedUrl = clanInviteUrl?.trim() ?? '';
  if (!trimmedUrl) {
    return '';
  }
  const trimmedPrefix = clanInvitePrefix?.trim() ?? '';
  return trimmedPrefix ? `${trimmedPrefix} ${trimmedUrl}` : trimmedUrl;
}

export function resolveXWebIntentParts({
  text,
  includeUrl = false,
  customUrl = null,
  includeClanInvite = false,
  clanInviteUrl = null,
  clanInvitePrefix = null,
}: BuildXWebIntentOptions): ResolvedXWebIntentParts {
  const trimmedUrl = includeUrl ? (customUrl?.trim() ?? '') : '';
  const inviteLine = includeClanInvite
    ? formatClanInviteLine(clanInviteUrl, clanInvitePrefix)
    : '';

  if (!inviteLine) {
    return {
      text,
      url: trimmedUrl || null,
    };
  }

  const lines: string[] = [];
  const baseText = text.replace(/\s+$/, '');
  if (baseText) {
    lines.push(baseText);
  }
  if (trimmedUrl) {
    lines.push(trimmedUrl);
  }
  lines.push(inviteLine);

  return {
    text: lines.join('\n'),
    url: null,
  };
}

export function composeXIntentText(options: BuildXWebIntentOptions): string {
  return resolveXWebIntentParts(options).text;
}

export function countTotalXCharacters(options: BuildXWebIntentOptions): number {
  const { text: resolvedText, url } = resolveXWebIntentParts(options);
  const textLen = countPostCharacters(resolvedText);
  if (!url) {
    return textLen;
  }
  const separator = resolvedText.trim().length > 0 ? 1 : 0;
  return textLen + separator + countPostCharacters(url);
}

export function buildXWebIntentUrl(options: BuildXWebIntentOptions): string {
  const params = new URLSearchParams();
  const { text: resolvedText, url } = resolveXWebIntentParts(options);

  if (resolvedText.trim().length > 0) {
    params.set('text', resolvedText);
  }

  if (url) {
    params.set('url', url);
  }

  const query = params.toString();
  return query ? `${X_WEB_INTENT_BASE_URL}?${query}` : X_WEB_INTENT_BASE_URL;
}

export function openXWebIntent(options: BuildXWebIntentOptions): string {
  const intentUrl = buildXWebIntentUrl(options);
  window.open(intentUrl, '_blank', 'noopener,noreferrer');
  return intentUrl;
}
