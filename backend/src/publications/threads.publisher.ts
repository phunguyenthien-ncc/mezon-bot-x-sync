import { Injectable, Logger, Optional } from '@nestjs/common';
import { SocialPlatform } from '@prisma/client';
import { MediaService, type PreparedThreadsImage } from '../media/media.service';
import {
  appendCdnSignature,
  extractChannelIdFromMezonCdnUrl,
  isMezonCdnHost,
} from '../mezon/attachment-url';
import { MezonBotService } from '../mezon/mezon-bot.service';
import type { PostAttachment } from '../posts/posts.types';
import type { PublisherAdapter, PublishInput, PublishResult } from './publisher.interface';

export const THREADS_API_BASE = 'https://graph.threads.net/v1.0';
export const THREADS_MAX_CHAR_COUNT = 500;
export const THREADS_MIN_CAROUSEL_ITEMS = 2;
export const THREADS_MAX_CAROUSEL_ITEMS = 20;

const REQUEST_TIMEOUT_MS = 25_000;
const CONTAINER_POLL_INTERVAL_MS = 1_500;
const CONTAINER_POLL_MAX_ATTEMPTS = 20;
const IMAGE_PREPARE_CONCURRENCY = 4;

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  };

  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif)(?:[?#]|$)/i;

export class ThreadsPublishError extends Error {
  constructor(
    message: string,
    public readonly options: {
      statusCode?: number;
      retryable: boolean;
      code?: number;
    },
  ) {
    super(message);
    this.name = 'ThreadsPublishError';
  }
}

interface ThreadsGraphErrorBody {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    error_user_title?: string;
    error_user_msg?: string;
    is_transient?: boolean;
  };
}

interface ThreadsContainerResponse extends ThreadsGraphErrorBody {
  id?: string;
}

interface ThreadsStatusResponse extends ThreadsGraphErrorBody {
  status?: 'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED' | string;
  error_message?: string;
}

interface ThreadsPermalinkResponse extends ThreadsGraphErrorBody {
  permalink?: string;
}

export interface ThreadsPublisherDeps {
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  getCdnSignature?: (channelId: string) => Promise<string | null>;
  prepareThreadsImageUrl?: (imageUrl: string) => Promise<PreparedThreadsImage>;
  pollIntervalMs?: number;
  pollMaxAttempts?: number;
}

export function isThreadsImageAttachment(attachment: PostAttachment): boolean {
  const mime = (attachment.mime_type ?? '').trim().toLowerCase();
  if (mime.startsWith('image/')) return true;
  const filename = (attachment.filename ?? '').trim();
  const url = (attachment.url ?? '').trim();
  return IMAGE_EXT_REGEX.test(filename) || IMAGE_EXT_REGEX.test(url);
}

export function countUnicodeChars(text: string): number {
  return Array.from(text).length;
}

export function truncateUnicodeText(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  if (maxChars <= 1) return chars.slice(0, Math.max(0, maxChars)).join('');

  const slice = chars.slice(0, maxChars - 1).join('');
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace > maxChars * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${trimmed.trimEnd()}…`;
}

export function formatThreadsText(
  rawContent: string,
  includeUrl: boolean,
  customUrl: string | null,
  maxChars = THREADS_MAX_CHAR_COUNT,
): string {
  const baseText = (rawContent ?? '').trim();
  const url = includeUrl ? (customUrl ?? '').trim() : '';

  if (!url || baseText.includes(url)) {
    return truncateUnicodeText(baseText, maxChars);
  }

  if (!baseText) {
    return truncateUnicodeText(url, maxChars);
  }

  const separator = '\n\n';
  const combined = `${baseText}${separator}${url}`;
  if (countUnicodeChars(combined) <= maxChars) {
    return combined;
  }

  const urlLen = countUnicodeChars(url);
  const sepLen = countUnicodeChars(separator);
  const availableForText = maxChars - urlLen - sepLen;

  if (availableForText <= 1) {
    return truncateUnicodeText(combined, maxChars);
  }

  const truncatedBase = truncateUnicodeText(baseText, availableForText);
  return `${truncatedBase}${separator}${url}`;
}

/**
 * Appends global Clan Invite link (from app_settings) to post content if configured
 * and not already present in the text.
 */
export function appendClanInviteToContent(
  content: string,
  clanInviteUrl?: string | null,
  clanInvitePrefix?: string | null,
): string {
  const base = (content ?? '').trim();
  const url = (clanInviteUrl ?? '').trim();
  if (!url || base.includes(url)) {
    return base;
  }
  const prefix = (clanInvitePrefix ?? '').trim();
  const line = prefix ? `${prefix} ${url}` : url;
  return base ? `${base}\n\n${line}` : line;
}

export function redactAccessToken(message: string, token: string): string {
  if (!token) return message;
  return message.split(token).join('[REDACTED]');
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

@Injectable()
export class ThreadsPublisher implements PublisherAdapter {
  readonly platform = SocialPlatform.threads;
  private readonly logger = new Logger(ThreadsPublisher.name);

  constructor(
    @Optional() private readonly mezonBotService?: MezonBotService,
    @Optional() private readonly mediaService?: MediaService,
  ) {}

  async publish(input: PublishInput, deps?: ThreadsPublisherDeps): Promise<PublishResult> {
    const fetchImpl = deps?.fetchImpl ?? fetch;
    const sleepImpl = deps?.sleepImpl ?? defaultSleep;
    const pollIntervalMs = deps?.pollIntervalMs ?? CONTAINER_POLL_INTERVAL_MS;
    const pollMaxAttempts = deps?.pollMaxAttempts ?? CONTAINER_POLL_MAX_ATTEMPTS;
    const getCdnSignature =
      deps?.getCdnSignature ??
      (this.mezonBotService
        ? (channelId: string) => this.mezonBotService!.getCdnSignature(channelId)
        : undefined);
    const prepareImage =
      deps?.prepareThreadsImageUrl ??
      (this.mediaService
        ? (url: string) => this.mediaService!.prepareThreadsImageUrl(url, { fetchImpl })
        : undefined);

    const userId = input.externalAccountId?.trim();
    const accessToken = input.accessToken?.trim();
    if (!userId || !accessToken) {
      throw new ThreadsPublishError(
        'Thiếu thông tin tài khoản Threads (externalAccountId hoặc accessToken).',
        { retryable: false },
      );
    }

    const formattedText = formatThreadsText(input.content, input.includeUrl, input.customUrl);
    const resolvedUrls = await this.resolveImageUrls(input.attachments ?? [], getCdnSignature);

    if (!formattedText && resolvedUrls.length === 0) {
      throw new ThreadsPublishError(
        'Bài viết không có nội dung văn bản và không có ảnh hợp lệ để đăng lên Threads.',
        { retryable: false },
      );
    }

    const cleanups: Array<() => void> = [];

    try {
      const imageUrls = await mapWithConcurrency(
        resolvedUrls,
        IMAGE_PREPARE_CONCURRENCY,
        async (rawUrl) => {
          if (!prepareImage) {
            return rawUrl;
          }
          const prepared = await prepareImage(rawUrl);
          if (prepared.cleanup) {
            cleanups.push(prepared.cleanup);
          }
          return prepared.url;
        },
      );

      let creationId: string;

      if (imageUrls.length === 0) {
        creationId = await this.createContainer(
          userId,
          accessToken,
          {
            media_type: 'TEXT',
            text: formattedText,
          },
          fetchImpl,
        );
      } else if (imageUrls.length === 1) {
        creationId = await this.createContainer(
          userId,
          accessToken,
          {
            media_type: 'IMAGE',
            image_url: imageUrls[0],
            ...(formattedText ? { text: formattedText } : {}),
          },
          fetchImpl,
        );
        await this.waitForContainerReady(
          creationId,
          accessToken,
          fetchImpl,
          sleepImpl,
          pollIntervalMs,
          pollMaxAttempts,
        );
      } else {
        const carouselImages = imageUrls.slice(0, THREADS_MAX_CAROUSEL_ITEMS);
        const itemContainerIds = await mapWithConcurrency(
          carouselImages,
          IMAGE_PREPARE_CONCURRENCY,
          (imageUrl) =>
            this.createContainer(
              userId,
              accessToken,
              {
                media_type: 'IMAGE',
                image_url: imageUrl,
                is_carousel_item: 'true',
              },
              fetchImpl,
            ),
        );

        await Promise.all(
          itemContainerIds.map((itemId) =>
            this.waitForContainerReady(
              itemId,
              accessToken,
              fetchImpl,
              sleepImpl,
              pollIntervalMs,
              pollMaxAttempts,
            ),
          ),
        );

        creationId = await this.createContainer(
          userId,
          accessToken,
          {
            media_type: 'CAROUSEL',
            children: itemContainerIds.join(','),
            ...(formattedText ? { text: formattedText } : {}),
          },
          fetchImpl,
        );

        await this.waitForContainerReady(
          creationId,
          accessToken,
          fetchImpl,
          sleepImpl,
          pollIntervalMs,
          pollMaxAttempts,
        );
      }

      const externalPostId = await this.publishContainer(
        userId,
        accessToken,
        creationId,
        fetchImpl,
        sleepImpl,
      );
      const externalUrl = await this.fetchPermalinkBestEffort(externalPostId, accessToken, fetchImpl);

      this.logger.log(
        `Published post ${input.postId} to Threads (${imageUrls.length} images) -> ${externalPostId}`,
      );

      return {
        externalPostId,
        externalUrl,
      };
    } finally {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }

  private async resolveImageUrls(
    attachments: PostAttachment[],
    getCdnSignature?: (channelId: string) => Promise<string | null>,
  ): Promise<string[]> {
    const rawImageUrls = attachments
      .filter(isThreadsImageAttachment)
      .map((att) => (att.url ?? '').trim())
      .filter((url) => /^https?:\/\//i.test(url))
      .slice(0, THREADS_MAX_CAROUSEL_ITEMS);

    if (rawImageUrls.length === 0) return [];

    const signatureByChannel = new Map<string, string | null>();
    const resolved: string[] = [];

    for (const rawUrl of rawImageUrls) {
      let finalUrl = rawUrl;
      try {
        const parsed = new URL(rawUrl);
        if (getCdnSignature && isMezonCdnHost(parsed.hostname)) {
          const channelId = extractChannelIdFromMezonCdnUrl(rawUrl);
          if (channelId) {
            let signature = signatureByChannel.get(channelId);
            if (signature === undefined) {
              try {
                signature = await getCdnSignature(channelId);
              } catch {
                signature = null;
              }
              signatureByChannel.set(channelId, signature);
            }
            if (signature) {
              finalUrl = appendCdnSignature(rawUrl, signature);
            }
          }
        }
      } catch {
        // Keep rawUrl if URL parsing fails
      }
      resolved.push(finalUrl);
    }

    return resolved;
  }

  private async createContainer(
    userId: string,
    accessToken: string,
    params: Record<string, string>,
    fetchImpl: typeof fetch,
  ): Promise<string> {
    const endpoint = `${THREADS_API_BASE}/${encodeURIComponent(userId)}/threads`;
    const body = new URLSearchParams({
      ...params,
      access_token: accessToken,
    });

    const data = await this.requestJson<ThreadsContainerResponse>(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
      accessToken,
      fetchImpl,
    );

    if (!data.id) {
      throw new ThreadsPublishError('Threads API không trả về creation_id khi tạo media container.', {
        retryable: true,
      });
    }

    return data.id;
  }

  private async waitForContainerReady(
    containerId: string,
    accessToken: string,
    fetchImpl: typeof fetch,
    sleepImpl: (ms: number) => Promise<void>,
    pollIntervalMs: number,
    pollMaxAttempts: number,
  ): Promise<void> {
    const endpoint = `${THREADS_API_BASE}/${encodeURIComponent(containerId)}?fields=status,error_message&access_token=${encodeURIComponent(accessToken)}`;

    for (let attempt = 1; attempt <= pollMaxAttempts; attempt += 1) {
      let data: ThreadsStatusResponse;
      try {
        data = await this.requestJson<ThreadsStatusResponse>(
          endpoint,
          { method: 'GET' },
          accessToken,
          fetchImpl,
        );
      } catch (err) {
        // Meta eventual consistency: newly created container can briefly return code=24 ("does not exist")
        if (
          err instanceof ThreadsPublishError &&
          err.options.code === 24 &&
          attempt < pollMaxAttempts
        ) {
          await sleepImpl(pollIntervalMs);
          continue;
        }
        throw err;
      }

      const status = (data.status ?? '').toUpperCase();
      if (status === 'FINISHED' || status === 'PUBLISHED') {
        return;
      }

      if (status === 'ERROR' || status === 'EXPIRED') {
        const detail = data.error_message ? `: ${data.error_message}` : '';
        throw new ThreadsPublishError(
          `Threads xử lý media container thất bại (${status})${detail}`,
          { retryable: false },
        );
      }

      if (attempt < pollMaxAttempts) {
        await sleepImpl(pollIntervalMs);
      }
    }

    throw new ThreadsPublishError(
      'Threads mất quá nhiều thời gian xử lý media container (timeout).',
      { retryable: true },
    );
  }

  private async publishContainer(
    userId: string,
    accessToken: string,
    creationId: string,
    fetchImpl: typeof fetch,
    sleepImpl: (ms: number) => Promise<void> = defaultSleep,
  ): Promise<string> {
    const endpoint = `${THREADS_API_BASE}/${encodeURIComponent(userId)}/threads_publish`;
    const body = new URLSearchParams({
      creation_id: creationId,
      access_token: accessToken,
    });

    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const data = await this.requestJson<ThreadsContainerResponse>(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
          },
          accessToken,
          fetchImpl,
        );

        if (!data.id) {
          throw new ThreadsPublishError('Threads API không trả về ID bài viết sau khi publish.', {
            retryable: true,
          });
        }

        return data.id;
      } catch (err) {
        if (
          err instanceof ThreadsPublishError &&
          err.options.code === 24 &&
          attempt < maxAttempts
        ) {
          await sleepImpl(CONTAINER_POLL_INTERVAL_MS);
          continue;
        }
        throw err;
      }
    }

    throw new ThreadsPublishError('Threads API không thể publish media container.', {
      retryable: true,
    });
  }

  private async fetchPermalinkBestEffort(
    postId: string,
    accessToken: string,
    fetchImpl: typeof fetch,
  ): Promise<string | null> {
    const endpoint = `${THREADS_API_BASE}/${encodeURIComponent(postId)}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`;
    try {
      const data = await this.requestJson<ThreadsPermalinkResponse>(
        endpoint,
        { method: 'GET' },
        accessToken,
        fetchImpl,
      );
      return data.permalink?.trim() || null;
    } catch {
      return null;
    }
  }

  private async requestJson<T extends ThreadsGraphErrorBody>(
    url: string,
    init: RequestInit,
    accessToken: string,
    fetchImpl: typeof fetch,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : 'Lỗi kết nối mạng';
      throw new ThreadsPublishError(
        `Không thể kết nối tới Threads API: ${redactAccessToken(rawMsg, accessToken)}`,
        { retryable: true },
      );
    }

    const payload = (await response.json().catch(() => ({}))) as T;

    if (!response.ok || payload.error) {
      const err = payload.error;
      const errCode = err?.code;
      const errSubcode = err?.error_subcode;
      const parts = [
        err?.error_user_title,
        err?.error_user_msg,
        err?.message || (!err?.error_user_msg ? `HTTP ${response.status}` : undefined),
      ].filter((p): p is string => Boolean(p && p.trim()));

      const codeMeta =
        errCode !== undefined || errSubcode !== undefined
          ? ` [code=${errCode ?? '-'}${errSubcode !== undefined ? `, subcode=${errSubcode}` : ''}]`
          : '';

      const errMessage = redactAccessToken(`${parts.join(' — ')}${codeMeta}`, accessToken);
      const retryable =
        Boolean(err?.is_transient) ||
        response.status >= 500 ||
        response.status === 429 ||
        errCode === 1 ||
        errCode === 2;

      throw new ThreadsPublishError(`Threads API lỗi (${response.status}): ${errMessage}`, {
        statusCode: response.status,
        retryable,
        code: errCode,
      });
    }

    return payload;
  }
}
