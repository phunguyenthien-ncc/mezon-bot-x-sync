import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { lookup as dnsLookup } from 'dns/promises';
import { isIP } from 'net';
import { basename } from 'path';
import sharp from 'sharp';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import {
  appendCdnSignature,
  extractChannelIdFromMezonCdnUrl,
  isMezonCdnHost,
} from '../mezon/attachment-url';
import { MezonBotService } from '../mezon/mezon-bot.service';

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB
export const THREADS_SAFE_IMAGE_BYTES = Math.floor(7.5 * 1024 * 1024); // 7.5 MB (< Threads 8MB hard limit)
const THREADS_MAX_DIMENSION = 2048;
const THREADS_PROXY_TTL_SEC = 15 * 60; // 15 minutes
const FETCH_TIMEOUT_MS = 15_000;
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

function isPublicHttpsBaseUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
  } catch {
    return false;
  }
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

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly lookupFn: DnsLookupFn;
  private readonly fetchFn: typeof fetch;

  constructor(
    @Optional() private readonly mezonBotService?: MezonBotService,
    @Optional() @Inject(APP_CONFIG) private readonly config?: AppConfig,
  ) {
    this.lookupFn = (hostname) => dnsLookup(hostname, { all: true });
    this.fetchFn = fetch;
  }

  private getProxySigningSecret(): string {
    return (
      this.config?.tokenEncryptionKey ||
      this.config?.mezon?.token ||
      this.config?.databaseUrl ||
      'mezon-sync-threads-media-proxy'
    );
  }

  private signThreadsProxyParams(url: string, exp: number): string {
    return createHmac('sha256', this.getProxySigningSecret())
      .update(`${exp}:${url}`)
      .digest('hex')
      .slice(0, 32);
  }

  buildThreadsProxyUrl(imageUrl: string, nowMs = Date.now()): string | null {
    if (!isPublicHttpsBaseUrl(this.config?.publicBaseUrl)) {
      return null;
    }
    const exp = Math.floor(nowMs / 1000) + THREADS_PROXY_TTL_SEC;
    const sig = this.signThreadsProxyParams(imageUrl, exp);
    const params = new URLSearchParams({
      url: imageUrl,
      exp: String(exp),
      sig,
    });
    return `${this.config!.publicBaseUrl}/api/media/threads-image?${params.toString()}`;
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
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();

      if (lastOutput.byteLength <= THREADS_SAFE_IMAGE_BYTES) {
        return lastOutput;
      }
    }

    return lastOutput;
  }

  async getCompressedThreadsImage(
    rawUrl: string,
    expRaw: string,
    sigRaw: string,
    deps?: { fetchImpl?: typeof fetch; lookup?: DnsLookupFn; nowMs?: number },
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const url = (rawUrl ?? '').trim();
    const exp = Number(expRaw);
    const sig = (sigRaw ?? '').trim();

    if (!url || !Number.isFinite(exp) || !sig) {
      throw new BadRequestException('Thiếu tham số xác thực ảnh nén Threads.');
    }

    const nowSec = Math.floor((deps?.nowMs ?? Date.now()) / 1000);
    if (exp < nowSec) {
      throw new BadRequestException('Link ảnh nén tạm cho Threads đã hết hạn.');
    }

    const expectedSig = this.signThreadsProxyParams(url, exp);
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new BadRequestException('Chữ ký xác thực ảnh nén Threads không hợp lệ.');
    }

    const media = await this.fetchMedia(url, {
      fetchImpl: deps?.fetchImpl,
      lookup: deps?.lookup,
    });
    const originalMb = (media.buffer.byteLength / (1024 * 1024)).toFixed(2);
    const compressedBuffer = await this.compressImageForThreads(media.buffer);
    const compressedMb = (compressedBuffer.byteLength / (1024 * 1024)).toFixed(2);
    this.logger.log(
      `Served compressed Threads image ${media.filename}: ${originalMb}MB (${media.contentType}) -> ${compressedMb}MB (image/jpeg)`,
    );

    return {
      buffer: compressedBuffer,
      contentType: 'image/jpeg',
    };
  }

  async prepareThreadsImageUrl(
    imageUrl: string,
    deps?: { fetchImpl?: typeof fetch; lookup?: DnsLookupFn },
  ): Promise<PreparedThreadsImage> {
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

    // 2. If HEAD didn't give size/format, fetch once to verify whether compression is actually needed
    if (detectedBytes === null) {
      const media = await this.fetchMedia(imageUrl, {
        fetchImpl,
        ...(deps?.lookup ? { lookup: deps.lookup } : {}),
      });
      detectedBytes = media.buffer.byteLength;
      detectedContentType = media.contentType;
      if (
        media.buffer.byteLength <= THREADS_SAFE_IMAGE_BYTES &&
        isThreadsNativeContentType(media.contentType)
      ) {
        return { url: imageUrl, compressed: false };
      }
    }

    // 3. Stateless signed HTTPS proxy URL (works on both Vercel Serverless and VPS; 0 external services)
    const proxyUrl = this.buildThreadsProxyUrl(imageUrl);
    if (proxyUrl) {
      return {
        url: proxyUrl,
        compressed: true,
      };
    }

    // 4. PUBLIC_BASE_URL not configured (e.g. localhost) -> return concise user-friendly error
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
