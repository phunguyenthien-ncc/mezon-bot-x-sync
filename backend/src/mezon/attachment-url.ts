import type { PostAttachment } from '../posts/posts.types';

export interface ParsedAttachment {
  filename: string;
  filetype: string;
  url: string;
}

export interface ResolveAttachmentOptions {
  signature?: string | null;
  channelId?: string;
  defaultHost?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_FALLBACK_FOLDER = '0000000000000000';
const DEFAULT_HEAD_TIMEOUT_MS = 4000;
const PRESIGN_ID_PATTERN = /^([a-fA-F0-9]+\/)?\d{15,}(?:_.+)?(?:\.[a-zA-Z0-9]+)?$/i;
const HTTP_URL_PATTERN = /https?:\/\/[^\s"'<>]+/gi;

export const PROBE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.mp4',
  '.mov',
  '.pdf',
  '.xlsx',
  '.docx',
  '.csv',
  '.txt',
  '.md',
  '.json',
  '.html',
  '.css',
  '.js',
  '.ts',
  '.py',
  '.yaml',
  '.xml',
] as const;

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.ts': 'text/typescript',
  '.py': 'text/x-python',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.xml': 'application/xml',
};

const FILETYPE_EXTENSION_RULES: Array<[RegExp, string]> = [
  [/png/i, '.png'],
  [/jpe?g/i, '.jpg'],
  [/webp/i, '.webp'],
  [/gif/i, '.gif'],
  [/bmp/i, '.bmp'],
  [/svg/i, '.svg'],
  [/mp4/i, '.mp4'],
  [/quicktime|mov/i, '.mov'],
  [/webm/i, '.webm'],
  [/pdf/i, '.pdf'],
  [/spreadsheet|xlsx/i, '.xlsx'],
  [/wordprocessing|docx/i, '.docx'],
  [/csv/i, '.csv'],
  [/markdown/i, '.md'],
  [/json/i, '.json'],
  [/html/i, '.html'],
  [/plain|text/i, '.txt'],
];

const KNOWN_EXTENSIONS = new Set(Object.keys(EXTENSION_MIME_MAP));

export function getDefaultCdnHost(): string {
  const configured = process.env.MEZON_CDN_HOST?.trim();
  return configured ? configured.replace(/^https?:\/\//i, '').replace(/\/+$/, '') : 'cdn.mezon.ai';
}

export function isMezonCdnHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  const configured = getDefaultCdnHost().toLowerCase();
  return lower === 'cdn.mezon.ai' || lower === 'cdn.komu.vn' || lower === configured;
}

export function toHexFolderId(threadOrChannelId?: string): string {
  const trimmed = threadOrChannelId?.trim();
  if (!trimmed) return DEFAULT_FALLBACK_FOLDER;
  if (/^\d+$/.test(trimmed)) {
    try {
      const hex = BigInt(trimmed).toString(16);
      return hex || DEFAULT_FALLBACK_FOLDER;
    } catch {
      return DEFAULT_FALLBACK_FOLDER;
    }
  }
  return trimmed;
}

export function extractChannelIdFromMezonCdnUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!isMezonCdnHost(parsed.hostname)) return null;
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    const folder = segments[0];
    if (!/^[a-fA-F0-9]{8,20}$/.test(folder) || /^0+$/.test(folder)) return null;
    return BigInt(`0x${folder}`).toString(10);
  } catch {
    return null;
  }
}

export function mezonCdnUrlFor(
  filenameOrUrl: string,
  threadOrChannelId?: string,
  defaultHost = getDefaultCdnHost(),
): string {
  const trimmed = filenameOrUrl.trim();
  if (!trimmed) return '';

  const hexFolder = toHexFolderId(threadOrChannelId);

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (!isMezonCdnHost(parsed.hostname)) {
        return trimmed;
      }
      const cleanPath = parsed.pathname.replace(/^\/+/, '');
      if (cleanPath && !cleanPath.includes('/')) {
        return `${parsed.origin}/${hexFolder}/${cleanPath}${parsed.search}`;
      }
      return trimmed;
    } catch {
      return trimmed;
    }
  }

  const queryIndex = trimmed.indexOf('?');
  const pathPart = (queryIndex >= 0 ? trimmed.slice(0, queryIndex) : trimmed).replace(/^\/+/, '');
  const queryPart = queryIndex >= 0 ? trimmed.slice(queryIndex) : '';

  if (!pathPart) return '';

  const fullPath = pathPart.includes('/') ? pathPart : `${hexFolder}/${pathPart}`;
  return `https://${defaultHost}/${fullPath}${queryPart}`;
}

export function appendCdnSignature(rawUrl: string, signature?: string | null): string {
  const trimmedUrl = rawUrl.trim();
  const cleanSig = signature?.trim().replace(/^[?&]+/, '');
  if (!trimmedUrl || !cleanSig) {
    return trimmedUrl;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    return trimmedUrl;
  }

  if (!isMezonCdnHost(parsed.hostname)) {
    return trimmedUrl;
  }

  const baseUrl = `${parsed.origin}${parsed.pathname}`;
  const rawQuery = parsed.search.replace(/^\?/, '');

  if (!rawQuery) {
    return `${baseUrl}?${cleanSig}`;
  }

  if (rawQuery === cleanSig || rawQuery.includes(cleanSig)) {
    return trimmedUrl;
  }

  // Existing query is a bare signature (e.g. "1798255294-abc..." even with trailing base64 "=" padding)
  if (!rawQuery.includes('=') || /^\d{10,}-/.test(rawQuery)) {
    return `${baseUrl}?${cleanSig}`;
  }

  // Replace trailing bare signature appended after key=value query params if present
  const parts = rawQuery.split('&').filter((part) => part && !/^\d{10,}-/.test(part));
  return `${baseUrl}?${parts.join('&')}&${cleanSig}`;
}

export function stripQueryString(url: string): string {
  const idx = url.indexOf('?');
  return idx >= 0 ? url.slice(0, idx) : url;
}

export function getExtensionFromPath(pathOrUrl: string): string {
  const clean = stripQueryString(pathOrUrl).trim();
  const lastSegment = clean.split('/').pop() ?? '';
  const dotIndex = lastSegment.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === lastSegment.length - 1) return '';
  const ext = lastSegment.slice(dotIndex).toLowerCase();
  return /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '';
}

function inferExtensionFromFiletype(filetype: string): string {
  const trimmed = filetype.trim();
  if (!trimmed) return '';
  if (KNOWN_EXTENSIONS.has(`.${trimmed.toLowerCase()}`)) {
    return `.${trimmed.toLowerCase()}`;
  }
  for (const [pattern, ext] of FILETYPE_EXTENSION_RULES) {
    if (pattern.test(trimmed)) return ext;
  }
  return '';
}

function inferMimeType(filetype: string, pathOrUrl: string): string {
  const normalizedType = filetype.trim().toLowerCase();
  const ext = getExtensionFromPath(pathOrUrl);
  if (normalizedType.includes('/')) {
    return normalizedType.split(';')[0].trim();
  }
  if (ext && EXTENSION_MIME_MAP[ext]) {
    return EXTENSION_MIME_MAP[ext];
  }
  if (normalizedType === 'image') {
    return 'image/png';
  }
  if (normalizedType) {
    const inferredExt = inferExtensionFromFiletype(normalizedType);
    if (inferredExt && EXTENSION_MIME_MAP[inferredExt]) {
      return EXTENSION_MIME_MAP[inferredExt];
    }
    return normalizedType;
  }
  return 'application/octet-stream';
}

function isSdkInternalNoise(value: string): boolean {
  const lower = value.toLowerCase();
  return lower.endsWith('.db') || lower.includes('.db/') || lower.includes(':443');
}

function extractFilenameFromUrl(url: string): string {
  const clean = stripQueryString(url);
  const seg = clean.split('/').pop()?.trim() ?? '';
  try {
    return decodeURIComponent(seg) || 'attachment';
  } catch {
    return seg || 'attachment';
  }
}

export function parseRawAttachments(
  raw: unknown,
  fallbackChannelId?: string,
  defaultHost = getDefaultCdnHost(),
): ParsedAttachment[] {
  const seenObjects = new Set<object>();
  const collected: ParsedAttachment[] = [];

  const pushAttachment = (item: ParsedAttachment) => {
    if (!item.url || isSdkInternalNoise(item.url)) return;
    collected.push(item);
  };

  const handleStringCandidate = (value: string, folderId: string, fromPresign = false) => {
    const trimmed = value.trim();
    if (!trimmed || isSdkInternalNoise(trimmed)) return;

    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        walk(JSON.parse(trimmed), folderId);
        return;
      } catch {
        // Not valid JSON; continue as plain string
      }
    }

    const urls = trimmed.match(HTTP_URL_PATTERN);
    if (urls && urls.length > 0) {
      for (const foundUrl of urls) {
        const cleanedUrl = foundUrl.replace(/[),.;]+$/, '');
        if (isSdkInternalNoise(cleanedUrl)) continue;
        // Skip plain non-media links unless they point to Mezon CDN or have a known media extension
        const ext = getExtensionFromPath(cleanedUrl);
        let isCdn = false;
        try {
          isCdn = isMezonCdnHost(new URL(cleanedUrl).hostname);
        } catch {
          isCdn = false;
        }
        if (!isCdn && !KNOWN_EXTENSIONS.has(ext)) continue;

        const normalizedUrl = mezonCdnUrlFor(cleanedUrl, folderId, defaultHost);
        pushAttachment({
          filename: extractFilenameFromUrl(normalizedUrl),
          filetype: ext ? (EXTENSION_MIME_MAP[ext] ?? '') : '',
          url: normalizedUrl,
        });
      }
      return;
    }

    if (fromPresign || PRESIGN_ID_PATTERN.test(trimmed)) {
      const normalizedUrl = mezonCdnUrlFor(trimmed, folderId, defaultHost);
      const ext = getExtensionFromPath(normalizedUrl);
      pushAttachment({
        filename: extractFilenameFromUrl(normalizedUrl),
        filetype: ext ? (EXTENSION_MIME_MAP[ext] ?? '') : '',
        url: normalizedUrl,
      });
      return;
    }

    const ext = getExtensionFromPath(trimmed);
    if (ext && KNOWN_EXTENSIONS.has(ext) && folderId) {
      const normalizedUrl = mezonCdnUrlFor(trimmed, folderId, defaultHost);
      pushAttachment({
        filename: extractFilenameFromUrl(normalizedUrl),
        filetype: EXTENSION_MIME_MAP[ext] ?? '',
        url: normalizedUrl,
      });
    }
  };

  const handleAttachmentObject = (obj: Record<string, unknown>, folderId: string) => {
    const rawUrlCandidate =
      (typeof obj.url === 'string' && obj.url) ||
      (typeof obj.file_url === 'string' && obj.file_url) ||
      (typeof obj.path === 'string' && obj.path) ||
      (typeof obj.href === 'string' && obj.href) ||
      (typeof obj.uri === 'string' && obj.uri) ||
      '';

    const rawFilenameCandidate =
      (typeof obj.filename === 'string' && obj.filename) ||
      (typeof obj.file_name === 'string' && obj.file_name) ||
      (typeof obj.name === 'string' && obj.name) ||
      '';

    const rawUrl = rawUrlCandidate.trim();
    const rawFilename = stripQueryString(rawFilenameCandidate).trim();

    if (!rawUrl && !rawFilename) return;
    if ((rawUrl && isSdkInternalNoise(rawUrl)) || (rawFilename && isSdkInternalNoise(rawFilename))) {
      return;
    }

    // Avoid treating non-attachment entities (like channel/user objects with only `name`) as attachments
    if (!rawUrl) {
      const hasKnownExt = KNOWN_EXTENSIONS.has(getExtensionFromPath(rawFilename));
      if (!hasKnownExt && !PRESIGN_ID_PATTERN.test(rawFilename)) {
        return;
      }
    }

    const filetype = [
      obj.filetype,
      obj.file_type,
      obj.mime_type,
      obj.content_type,
      obj.type,
      obj.ext,
      obj.extension,
      obj.file_extension,
      obj.format,
    ]
      .find((value): value is string => typeof value === 'string' && value.trim().length > 0)
      ?.trim() ?? '';

    const sourceRef = rawUrl || rawFilename;
    const queryIndex = sourceRef.indexOf('?');
    let basePart = queryIndex >= 0 ? sourceRef.slice(0, queryIndex) : sourceRef;
    const queryPart = queryIndex >= 0 ? sourceRef.slice(queryIndex) : '';

    const inferredExt = inferExtensionFromFiletype(filetype);
    if (inferredExt && !getExtensionFromPath(basePart)) {
      basePart = `${basePart}${inferredExt}`;
    }

    const normalizedUrl = mezonCdnUrlFor(`${basePart}${queryPart}`, folderId, defaultHost);
    let filename = rawFilename || extractFilenameFromUrl(normalizedUrl);
    if (inferredExt && !getExtensionFromPath(filename)) {
      filename = `${filename}${inferredExt}`;
    }

    const isImageObj =
      Boolean(obj.width || obj.height || obj.thumbnail) ||
      filetype.toLowerCase().startsWith('image');
    const resolvedFiletype =
      filetype ||
      (getExtensionFromPath(normalizedUrl)
        ? (EXTENSION_MIME_MAP[getExtensionFromPath(normalizedUrl)] ?? '')
        : isImageObj
          ? 'image'
          : '');

    pushAttachment({
      filename,
      filetype: resolvedFiletype,
      url: normalizedUrl,
    });
  };

  const walk = (node: unknown, currentFolderId: string, fromPresign = false): void => {
    if (node == null) return;

    if (typeof node === 'string') {
      handleStringCandidate(node, currentFolderId, fromPresign);
      return;
    }

    if (Array.isArray(node)) {
      for (const entry of node) {
        walk(entry, currentFolderId, fromPresign);
      }
      return;
    }

    if (typeof node !== 'object') return;
    if (node instanceof Uint8Array || Buffer.isBuffer(node)) return;
    if (seenObjects.has(node)) return;
    seenObjects.add(node);

    const obj = node as Record<string, unknown>;
    const nextFolderId =
      (typeof obj.thread_id === 'string' && obj.thread_id.trim()) ||
      (typeof obj.channel_id === 'string' && obj.channel_id.trim()) ||
      (typeof obj.clan_id === 'string' && obj.clan_id.trim()) ||
      currentFolderId ||
      (typeof obj.message_sender_id === 'string' && obj.message_sender_id.trim()) ||
      '';

    handleAttachmentObject(obj, nextFolderId);

    if (obj.presign_finish !== undefined) {
      walk(obj.presign_finish, nextFolderId, true);
    }

    const nestedKeys = [
      'attachments',
      'attachment',
      'files',
      'file',
      'content',
      'references',
      'referenced_message',
      'reply_to',
      'msg_references',
    ];

    for (const key of nestedKeys) {
      if (obj[key] !== undefined) {
        walk(obj[key], nextFolderId, false);
      }
    }
  };

  walk(raw, fallbackChannelId?.trim() ?? '');

  return dedupeParsedAttachments(collected);
}

export function dedupeParsedAttachments(items: ParsedAttachment[]): ParsedAttachment[] {
  const byKey = new Map<string, ParsedAttachment>();

  for (const item of items) {
    const cleanUrl = stripQueryString(item.url);
    const key = cleanUrl.toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      continue;
    }

    // Prefer entry with richer filetype/filename or signed query
    const score = (att: ParsedAttachment) =>
      (att.filetype && att.filetype !== 'application/octet-stream' ? 2 : 0) +
      (getExtensionFromPath(att.url) ? 2 : 0) +
      (att.url.includes('?') ? 1 : 0) +
      (att.filename && att.filename !== 'attachment' ? 1 : 0);

    if (score(item) > score(existing)) {
      byKey.set(key, item);
    }
  }

  return Array.from(byKey.values());
}

function buildProbeCandidates(
  att: ParsedAttachment,
  channelId: string | undefined,
  signature: string | null | undefined,
): string[] {
  const baseUrl = stripQueryString(att.url);
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return [appendCdnSignature(att.url, signature)];
  }

  const origins = [parsed.origin];
  if (parsed.hostname.toLowerCase() === 'cdn.mezon.ai') {
    origins.push('https://cdn.komu.vn');
  } else if (parsed.hostname.toLowerCase() === 'cdn.komu.vn') {
    origins.push('https://cdn.mezon.ai');
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  const originalFolder = segments.length >= 2 ? segments[0] : '';
  const filePart = segments.length >= 2 ? segments.slice(1).join('/') : segments[0] ?? '';

  const folders = new Set<string>();
  if (originalFolder) {
    folders.add(originalFolder);
    if (/^\d+$/.test(originalFolder)) {
      folders.add(toHexFolderId(originalFolder));
    }
  }
  if (channelId) {
    folders.add(toHexFolderId(channelId));
  }
  folders.add(DEFAULT_FALLBACK_FOLDER);

  const existingExt = getExtensionFromPath(filePart);
  const extensions = existingExt ? [''] : ['', ...PROBE_EXTENSIONS];

  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const origin of origins) {
    for (const folder of folders) {
      for (const ext of extensions) {
        const rawCandidate = `${origin}/${folder}/${filePart}${ext}`;
        const signed = appendCdnSignature(rawCandidate, signature);
        if (!seen.has(signed)) {
          seen.add(signed);
          candidates.push(signed);
        }
      }
    }
  }

  return candidates;
}

export async function resolveAttachmentUrl(
  att: ParsedAttachment,
  options: ResolveAttachmentOptions = {},
): Promise<PostAttachment> {
  const signature = options.signature;
  const timeoutMs = options.timeoutMs ?? DEFAULT_HEAD_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  const existingExt = getExtensionFromPath(att.url) || getExtensionFromPath(att.filename);
  const hasSpecificFiletype =
    Boolean(att.filetype) &&
    att.filetype.toLowerCase() !== 'application/octet-stream' &&
    att.filetype.toLowerCase() !== 'image';

  // Fast path: already has extension and specific filetype -> just sign and return
  if (existingExt && hasSpecificFiletype) {
    const signedUrl = appendCdnSignature(att.url, signature);
    return {
      url: signedUrl,
      mime_type: inferMimeType(att.filetype, signedUrl),
      filename: att.filename || extractFilenameFromUrl(signedUrl),
    };
  }

  // Fast path if already has extension (even with generic filetype like "image") -> infer MIME without probing
  if (existingExt) {
    const signedUrl = appendCdnSignature(att.url, signature);
    return {
      url: signedUrl,
      mime_type: inferMimeType(att.filetype, signedUrl),
      filename: att.filename || extractFilenameFromUrl(signedUrl),
    };
  }

  // Probe path: extensionless presign ID or unresolved CDN path -> HEAD probe with signature
  const candidates = buildProbeCandidates(att, options.channelId, signature);
  for (const candidateUrl of candidates) {
    try {
      const response = await fetchImpl(candidateUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) {
        const headerType = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
        const resolvedExt = getExtensionFromPath(candidateUrl);
        const filename =
          att.filename && getExtensionFromPath(att.filename)
            ? att.filename
            : extractFilenameFromUrl(candidateUrl);
        return {
          url: candidateUrl,
          mime_type:
            headerType && headerType !== 'application/octet-stream'
              ? headerType
              : inferMimeType(att.filetype, resolvedExt ? candidateUrl : filename),
          filename,
        };
      }
    } catch {
      // Ignore network/timeout error on probe candidate and try next
    }
  }

  // Fallback if probing failed (e.g. offline or expired token)
  const signedFallback = appendCdnSignature(att.url, signature);
  return {
    url: signedFallback,
    mime_type: inferMimeType(att.filetype, signedFallback),
    filename: att.filename || extractFilenameFromUrl(signedFallback),
  };
}

export async function resolveParsedAttachments(
  items: ParsedAttachment[],
  options: ResolveAttachmentOptions = {},
): Promise<PostAttachment[]> {
  const deduped = dedupeParsedAttachments(items);
  const resolved = await Promise.all(
    deduped.map((item) => resolveAttachmentUrl(item, options)),
  );

  const byUrl = new Map<string, PostAttachment>();
  for (const item of resolved) {
    if (!item.url) continue;
    if (!byUrl.has(item.url)) {
      byUrl.set(item.url, item);
    }
  }
  return Array.from(byUrl.values());
}
