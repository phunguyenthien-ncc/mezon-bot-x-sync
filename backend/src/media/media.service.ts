import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
  PayloadTooLargeException,
} from '@nestjs/common';
import { SocialPlatform } from '@prisma/client';
import { lookup as dnsLookup } from 'dns/promises';
import { isIP } from 'net';
import { basename } from 'path';
import sharp from 'sharp';
import { decryptToken } from '../common/token-crypto';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import {
  appendCdnSignature,
  extractChannelIdFromMezonCdnUrl,
  isMezonCdnHost,
} from '../mezon/attachment-url';
import { MezonBotService } from '../mezon/mezon-bot.service';
import { PrismaService } from '../prisma/prisma.service';

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB
export const THREADS_SAFE_IMAGE_BYTES = Math.floor(7.5 * 1024 * 1024); // 7.5 MB (< Threads 8MB hard limit)
const THREADS_MAX_DIMENSION = 2048;
const THREADS_RELAY_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const FACEBOOK_GRAPH_BASE_URL = 'https://graph.facebook.com/v21.0';
const FETCH_TIMEOUT_MS = 45_000;
const MAX_REDIRECTS = 3;

export interface ProxiedMedia {
  buffer: Buffer;
  contentType: string;
  filename: string;
}

export interface PreparedThreadsImage {
  url: string;
  compressed: boolean;
  cleanup?: () => void;
}

function isThreadsNativeContentType(contentType: string): boolean {
  const normalized = contentType.toLowerCase().split(';')[0].trim();
  return normalized === 'image/jpeg' || normalized === 'image/jpg' || normalized === 'image/png';
}

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal']);

export function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase();

  if (normalized.startsWith('::ffff:')) {
    return isPrivateIp(normalized.slice(7));
  }

  const version = isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (version === 6) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    ) {
      return true;
    }
    return false;
  }

  return false;
}

export function validateProxyUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new BadRequestException('Thiếu tham số url');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException('URL không hợp lệ');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException('Chỉ hỗ trợ giao thức http hoặc https');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new BadRequestException('Không cho phép proxy tới địa chỉ nội bộ');
  }

  if (isIP(hostname) && isPrivateIp(hostname)) {
    throw new BadRequestException('Không cho phép proxy tới địa chỉ IP nội bộ');
  }

  return parsed;
}

export function sanitizeFilename(rawName: string | undefined, fallback = 'attachment'): string {
  const cleaned = (rawName ?? '')
    .replace(/[\r\n"\\/:*?<>|]+/g, '_')
    .trim()
    .slice(0, 180);
  return cleaned || fallback;
}

function getImageCacheKey(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl;
  }
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly lookupFn: DnsLookupFn;
  private readonly fetchFn: typeof fetch;
  private readonly threadsRelayCache = new Map<string, { url: string; expiresAt: number }>();

  constructor(
    @Optional() private readonly mezonBotService?: MezonBotService,
    @Optional() @Inject(APP_CONFIG) private readonly config?: AppConfig,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    this.lookupFn = (hostname) => dnsLookup(hostname, { all: true });
    this.fetchFn = fetch;
  }

  private async resolveActiveFacebookCredentials(): Promise<{
    pageId: string;
    accessToken: string;
  } | null> {
    if (this.prisma?.socialAccount) {
      try {
        const account = await this.prisma.socialAccount.findFirst({
          where: { platform: SocialPlatform.facebook, isActive: true },
          orderBy: { createdAt: 'desc' },
          select: { externalId: true, accessToken: true },
        });
        if (account?.externalId && account?.accessToken) {
          const decrypted = decryptToken(account.accessToken, this.config?.tokenEncryptionKey);
          if (decrypted.trim()) {
            return { pageId: account.externalId.trim(), accessToken: decrypted.trim() };
          }
        }
      } catch (err) {
        this.logger.warn(
          `Could not resolve Facebook account for Threads media relay: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (this.config?.facebook?.pageId && this.config?.facebook?.pageAccessToken) {
      return {
        pageId: this.config.facebook.pageId.trim(),
        accessToken: this.config.facebook.pageAccessToken.trim(),
      };
    }

    return null;
  }

  async uploadTempCompressedPhotoToFacebook(
    buffer: Buffer,
    creds: { pageId: string; accessToken: string },
    filename = 'threads-image.jpg',
    fetchImpl: typeof fetch = this.fetchFn,
  ): Promise<string> {
    const formData = new FormData();
    formData.append(
      'source',
      new Blob([new Uint8Array(buffer)], { type: 'image/jpeg' }),
      filename.endsWith('.jpg') ? filename : `${filename}.jpg`,
    );
    formData.append('published', 'false');
    formData.append('temporary', 'true');
    formData.append('access_token', creds.accessToken);

    const uploadRes = await fetchImpl(
      `${FACEBOOK_GRAPH_BASE_URL}/${encodeURIComponent(creds.pageId)}/photos?fields=id,images`,
      {
        method: 'POST',
        body: formData,
        signal: AbortSignal.timeout(30_000),
      },
    );
    const uploadJson = (await uploadRes.json().catch(() => ({}))) as {
      id?: string;
      images?: Array<{ source?: string; width?: number }>;
      error?: { message?: string };
    };
    if (!uploadRes.ok || !uploadJson.id) {
      throw new BadGatewayException(
        `Không thể tạo ảnh tạm qua Facebook Graph (HTTP ${uploadRes.status}): ${uploadJson.error?.message ?? 'Unknown error'}`,
      );
    }

    const inlineSource = uploadJson.images?.[0]?.source?.trim();
    if (inlineSource) {
      return inlineSource;
    }

    const detailRes = await fetchImpl(
      `${FACEBOOK_GRAPH_BASE_URL}/${encodeURIComponent(uploadJson.id)}?fields=images&access_token=${encodeURIComponent(creds.accessToken)}`,
      {
        method: 'GET',
        signal: AbortSignal.timeout(15_000),
      },
    );
    const detailJson = (await detailRes.json().catch(() => ({}))) as {
      images?: Array<{ source?: string; width?: number }>;
      error?: { message?: string };
    };
    const cdnUrl = detailJson.images?.[0]?.source?.trim();
    if (!detailRes.ok || !cdnUrl) {
      throw new BadGatewayException(
        `Không lấy được URL ảnh tạm từ Facebook Graph (HTTP ${detailRes.status}): ${detailJson.error?.message ?? 'No image source'}`,
      );
    }

    return cdnUrl;
  }

  async compressImageForThreads(buffer: Buffer): Promise<Buffer> {
    const qualities = [82, 70, 55];
    let lastOutput = buffer;

    for (const quality of qualities) {
      lastOutput = await sharp(buffer)
        .rotate()
        .resize({
          width: THREADS_MAX_DIMENSION,
          height: THREADS_MAX_DIMENSION,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality })
        .toBuffer();

      if (lastOutput.byteLength <= THREADS_SAFE_IMAGE_BYTES) {
        return lastOutput;
      }
    }

    return lastOutput;
  }

  async prepareThreadsImageUrl(
    imageUrl: string,
    deps?: { fetchImpl?: typeof fetch; lookup?: DnsLookupFn },
  ): Promise<PreparedThreadsImage> {
    const cacheKey = getImageCacheKey(imageUrl);
    const cached = this.threadsRelayCache.get(cacheKey);
    if (cached) {
      if (cached.expiresAt > Date.now()) {
        return { url: cached.url, compressed: true };
      }
      this.threadsRelayCache.delete(cacheKey);
    }

    const fetchImpl = deps?.fetchImpl ?? this.fetchFn;
    let detectedBytes: number | null = null;
    let detectedContentType = '';

    // 1. Lightweight HEAD check to skip downloading small JPEG/PNG images
    try {
      const headRes = await fetchImpl(imageUrl, {
        method: 'HEAD',
        redirect: 'follow',
        signal: AbortSignal.timeout(10_000),
      });
      if (headRes.ok) {
        const declaredLength = Number(headRes.headers.get('content-length') ?? '0');
        detectedContentType = headRes.headers.get('content-type') ?? '';
        if (Number.isFinite(declaredLength) && declaredLength > 0) {
          detectedBytes = declaredLength;
          if (
            declaredLength <= THREADS_SAFE_IMAGE_BYTES &&
            isThreadsNativeContentType(detectedContentType)
          ) {
            return { url: imageUrl, compressed: false };
          }
        }
      }
    } catch {
      // Fallback to fetching full media if HEAD is unavailable
    }

    // 2. Download media if needed (either HEAD didn't give size/format or we need to compress via Facebook CDN relay)
    const fbCreds = await this.resolveActiveFacebookCredentials();
    let downloadedMedia: ProxiedMedia | null = null;

    if (detectedBytes === null || fbCreds) {
      const fetchOpts = {
        fetchImpl,
        ...(deps?.lookup ? { lookup: deps.lookup } : {}),
      };
      try {
        downloadedMedia = await this.fetchMedia(imageUrl, fetchOpts);
      } catch (err) {
        // Mezon CDN can briefly return HTTP 404/5xx right after uploading large 20-45MB files
        const isTransientMediaError =
          err instanceof BadGatewayException && /HTTP (404|5\d\d)/i.test(err.message);
        if (!isTransientMediaError) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
        downloadedMedia = await this.fetchMedia(imageUrl, fetchOpts);
      }
      detectedBytes = downloadedMedia.buffer.byteLength;
      detectedContentType = downloadedMedia.contentType;
      if (
        downloadedMedia.buffer.byteLength <= THREADS_SAFE_IMAGE_BYTES &&
        isThreadsNativeContentType(downloadedMedia.contentType)
      ) {
        return { url: imageUrl, compressed: false };
      }
    }

    // 3. Compress with sharp & host as hidden temporary Facebook photo (Meta CDN fbcdn.net -> works everywhere, bypasses Nginx Basic Auth)
    if (fbCreds && downloadedMedia) {
      try {
        const originalMb = (downloadedMedia.buffer.byteLength / (1024 * 1024)).toFixed(2);
        const compressedBuffer = await this.compressImageForThreads(downloadedMedia.buffer);
        const compressedMb = (compressedBuffer.byteLength / (1024 * 1024)).toFixed(2);
        const fbCdnUrl = await this.uploadTempCompressedPhotoToFacebook(
          compressedBuffer,
          fbCreds,
          downloadedMedia.filename.replace(/\.[^.]+$/, '.jpg'),
          fetchImpl,
        );
        this.threadsRelayCache.set(cacheKey, {
          url: fbCdnUrl,
          expiresAt: Date.now() + THREADS_RELAY_CACHE_TTL_MS,
        });
        this.logger.log(
          `Compressed & relayed Threads image ${downloadedMedia.filename} via Facebook temp CDN: ${originalMb}MB -> ${compressedMb}MB`,
        );
        return {
          url: fbCdnUrl,
          compressed: true,
        };
      } catch (err) {
        this.logger.warn(
          `Facebook temp photo relay failed for ${downloadedMedia.filename}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    // 4. No active Facebook Page relay available -> concise user-friendly error
    const sizeMb = (detectedBytes / (1024 * 1024)).toFixed(2);
    const errorMsg =
      detectedBytes > THREADS_SAFE_IMAGE_BYTES
        ? `Ảnh nặng ${sizeMb}MB vượt quá giới hạn 8MB của Threads.`
        : `Định dạng ảnh (${detectedContentType || 'không xác định'}) chưa tương thích với Threads (chỉ hỗ trợ JPEG/PNG).`;
    throw new PayloadTooLargeException(errorMsg);
  }

  async signMediaUrl(
    rawUrl: string,
    options?: {
      channelId?: string;
      forceRefresh?: boolean;
      getCdnSignature?: (channelId: string, forceRefresh?: boolean) => Promise<string | null>;
    },
  ): Promise<{ url: string; signed: boolean }> {
    const validated = validateProxyUrl(rawUrl);
    const normalized = validated.toString();
    if (!isMezonCdnHost(validated.hostname)) {
      return { url: normalized, signed: false };
    }

    const channelId =
      extractChannelIdFromMezonCdnUrl(normalized) || options?.channelId?.trim() || '';
    if (!channelId) {
      return { url: normalized, signed: false };
    }

    const getCdnSignature =
      options?.getCdnSignature ??
      (this.mezonBotService
        ? (chId: string, force?: boolean) => this.mezonBotService!.getCdnSignature(chId, force)
        : undefined);

    if (!getCdnSignature) {
      return { url: normalized, signed: false };
    }

    const freshSignature = await getCdnSignature(channelId, options?.forceRefresh);
    if (!freshSignature) {
      return { url: normalized, signed: false };
    }

    return {
      url: appendCdnSignature(normalized, freshSignature),
      signed: true,
    };
  }

  async fetchMedia(
    rawUrl: string,
    deps?: {
      lookup?: DnsLookupFn;
      fetchImpl?: typeof fetch;
      getCdnSignature?: (channelId: string) => Promise<string | null>;
    },
  ): Promise<ProxiedMedia> {
    const lookup = deps?.lookup ?? this.lookupFn;
    const fetchImpl = deps?.fetchImpl ?? this.fetchFn;
    const getCdnSignature =
      deps?.getCdnSignature ??
      (this.mezonBotService
        ? (channelId: string) => this.mezonBotService!.getCdnSignature(channelId)
        : undefined);

    const validatedInitial = validateProxyUrl(rawUrl);
    const candidateUrls = await this.buildFetchCandidates(validatedInitial, getCdnSignature);

    let lastResponse: Response | null = null;
    let finalUrl = validatedInitial;

    for (let idx = 0; idx < candidateUrls.length; idx += 1) {
      const attempt = await this.fetchSingleCandidate(candidateUrls[idx], lookup, fetchImpl);
      lastResponse = attempt.response;
      finalUrl = attempt.finalUrl;

      if (attempt.response && attempt.response.ok) {
        break;
      }

      const status = attempt.response?.status ?? 0;
      const retryableFallback = status === 401 || status === 403 || status === 404 || status >= 500;
      if (!retryableFallback || idx === candidateUrls.length - 1) {
        break;
      }
    }

    if (!lastResponse || !lastResponse.ok) {
      throw new BadGatewayException(
        `Nguồn media trả về lỗi HTTP ${lastResponse?.status ?? 'unknown'}`,
      );
    }

    const declaredLength = Number(lastResponse.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLength) && declaredLength > MAX_MEDIA_BYTES) {
      throw new PayloadTooLargeException('Kích thước file vượt quá giới hạn 20MB');
    }

    const arrayBuffer = await lastResponse.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_MEDIA_BYTES) {
      throw new PayloadTooLargeException('Kích thước file vượt quá giới hạn 20MB');
    }

    const contentType =
      lastResponse.headers.get('content-type')?.split(';')[0]?.trim() || 'application/octet-stream';
    const pathName = basename(finalUrl.pathname || '') || 'attachment';

    return {
      buffer: Buffer.from(arrayBuffer),
      contentType,
      filename: sanitizeFilename(decodeURIComponentSafe(pathName)),
    };
  }

  private async buildFetchCandidates(
    parsed: URL,
    getCdnSignature?: (channelId: string) => Promise<string | null>,
  ): Promise<URL[]> {
    const initialStr = parsed.toString();
    if (!isMezonCdnHost(parsed.hostname)) {
      return [parsed];
    }

    let freshSignature: string | null = null;
    if (getCdnSignature) {
      const channelId = extractChannelIdFromMezonCdnUrl(initialStr);
      if (channelId) {
        try {
          freshSignature = await getCdnSignature(channelId);
        } catch {
          freshSignature = null;
        }
      }
    }

    const signedPrimary = freshSignature ? appendCdnSignature(initialStr, freshSignature) : initialStr;
    const candidates: URL[] = [validateProxyUrl(signedPrimary)];

    // Fallback across Mezon's dual CDN hosts (cdn.mezon.ai <-> cdn.komu.vn) keeping ?signature
    const primaryUrl = candidates[0];
    const altHost =
      primaryUrl.hostname.toLowerCase() === 'cdn.mezon.ai'
        ? 'cdn.komu.vn'
        : primaryUrl.hostname.toLowerCase() === 'cdn.komu.vn'
          ? 'cdn.mezon.ai'
          : null;

    if (altHost) {
      const altUrl = new URL(primaryUrl.toString());
      altUrl.hostname = altHost;
      candidates.push(validateProxyUrl(altUrl.toString()));
    }

    return candidates;
  }

  private async fetchSingleCandidate(
    startUrl: URL,
    lookup: DnsLookupFn,
    fetchImpl: typeof fetch,
  ): Promise<{ response: Response | null; finalUrl: URL }> {
    let currentUrl = startUrl;
    let response: Response | null = null;

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      await this.assertPublicHost(currentUrl.hostname, lookup);

      try {
        response = await fetchImpl(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
      } catch {
        throw new BadGatewayException('Không thể kết nối tới nguồn media');
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new BadGatewayException('Phản hồi chuyển hướng không có header Location');
        }
        if (redirectCount === MAX_REDIRECTS) {
          throw new BadGatewayException('Quá nhiều lần chuyển hướng từ nguồn media');
        }
        currentUrl = validateProxyUrl(new URL(location, currentUrl).toString());
        continue;
      }

      break;
    }

    return { response, finalUrl: currentUrl };
  }

  private async assertPublicHost(hostname: string, lookup: DnsLookupFn): Promise<void> {
    const bareHost = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (isIP(bareHost)) {
      if (isPrivateIp(bareHost)) {
        throw new BadRequestException('Không cho phép proxy tới địa chỉ IP nội bộ');
      }
      return;
    }

    let records: Array<{ address: string }>;
    try {
      records = await lookup(bareHost);
    } catch {
      throw new BadGatewayException('Không phân giải được tên miền nguồn media');
    }

    if (records.length === 0 || records.some((record) => isPrivateIp(record.address))) {
      throw new BadRequestException('Không cho phép proxy tới địa chỉ IP nội bộ');
    }
  }
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
