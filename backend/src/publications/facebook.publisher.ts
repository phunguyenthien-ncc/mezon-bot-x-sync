import { Injectable, Logger, Optional } from '@nestjs/common';
import { SocialPlatform } from '@prisma/client';
import { MediaService } from '../media/media.service';
import type { PostAttachment } from '../posts/posts.types';
import type { PublisherAdapter, PublishInput, PublishResult } from './publisher.interface';

export const FACEBOOK_GRAPH_API_VERSION = 'v21.0';
export const FACEBOOK_GRAPH_BASE_URL = `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}`;
export const MAX_FACEBOOK_PHOTOS = 10;

const REQUEST_TIMEOUT_MS = 30_000;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp|avif)(?:[?#].*)?$/i;

// Facebook Graph API transient/rate-limit error codes safe to retry
const RETRYABLE_FB_ERROR_CODES = new Set([1, 2, 4, 17, 341, 613]);
// Error codes that often happen when Facebook's crawler fails to fetch an external/signed CDN URL
const URL_FETCH_FALLBACK_FB_CODES = new Set([3, 100, 324]);

interface FacebookGraphErrorBody {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

export class FacebookPublishError extends Error {
  readonly statusCode?: number;
  readonly fbErrorCode?: number;
  readonly fbErrorSubcode?: number;
  readonly isRetryable: boolean;
  readonly retryable: boolean;

  constructor(
    message: string,
    options?: {
      statusCode?: number;
      fbErrorCode?: number;
      fbErrorSubcode?: number;
      isRetryable?: boolean;
    },
  ) {
    super(message);
    this.name = 'FacebookPublishError';
    this.statusCode = options?.statusCode;
    this.fbErrorCode = options?.fbErrorCode;
    this.fbErrorSubcode = options?.fbErrorSubcode;
    this.isRetryable = options?.isRetryable ?? false;
    this.retryable = this.isRetryable;
  }
}

export interface FacebookPublisherOptions {
  graphBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

export function isFacebookImageAttachment(attachment: PostAttachment): boolean {
  const mime = (attachment.mime_type || '').toLowerCase().trim();
  if (mime.startsWith('image/')) {
    return true;
  }
  const filename = (attachment.filename || '').trim();
  const url = (attachment.url || '').trim();
  return IMAGE_EXTENSIONS.test(filename) || IMAGE_EXTENSIONS.test(url);
}

export function composeFacebookMessage(
  content: string,
  includeUrl: boolean,
  customUrl: string | null,
): string {
  const trimmedText = (content || '').trim();
  const trimmedUrl = includeUrl ? (customUrl || '').trim() : '';

  if (!trimmedUrl) {
    return trimmedText;
  }
  if (!trimmedText) {
    return trimmedUrl;
  }
  if (trimmedText.includes(trimmedUrl)) {
    return trimmedText;
  }
  return `${trimmedText}\n\n${trimmedUrl}`;
}

export function buildFacebookPostUrl(pageId: string, externalPostId: string): string {
  const trimmedId = externalPostId.trim();
  if (!trimmedId) {
    return `https://www.facebook.com/${encodeURIComponent(pageId)}`;
  }
  if (trimmedId.includes('_')) {
    return `https://www.facebook.com/${trimmedId}`;
  }
  return `https://www.facebook.com/${encodeURIComponent(pageId)}/posts/${encodeURIComponent(trimmedId)}`;
}

export function redactAccessToken(text: string, accessToken: string): string {
  const trimmed = accessToken.trim();
  if (!trimmed || !text) return text;
  return text.split(trimmed).join('[REDACTED]');
}

function isRetryableGraphError(statusCode?: number, fbErrorCode?: number): boolean {
  if (statusCode !== undefined && (statusCode === 429 || statusCode >= 500)) {
    return true;
  }
  if (fbErrorCode !== undefined && RETRYABLE_FB_ERROR_CODES.has(fbErrorCode)) {
    return true;
  }
  return false;
}

@Injectable()
export class FacebookPublisher implements PublisherAdapter {
  readonly platform = SocialPlatform.facebook;
  private readonly logger = new Logger(FacebookPublisher.name);
  private readonly graphBaseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(
    @Optional() private readonly mediaService?: MediaService,
    @Optional() options?: FacebookPublisherOptions,
  ) {
    this.graphBaseUrl = (options?.graphBaseUrl ?? FACEBOOK_GRAPH_BASE_URL).replace(/\/+$/, '');
    this.fetchFn = options?.fetchImpl ?? ((...args) => fetch(...args));
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const pageId = input.externalAccountId.trim();
    const accessToken = input.accessToken.trim();

    if (!pageId) {
      throw new FacebookPublishError('Thiếu Facebook Page ID (externalAccountId).', {
        isRetryable: false,
      });
    }
    if (!accessToken) {
      throw new FacebookPublishError('Thiếu Facebook Page Access Token.', {
        isRetryable: false,
      });
    }

    const message = composeFacebookMessage(input.content, input.includeUrl, input.customUrl);
    const images = (Array.isArray(input.attachments) ? input.attachments : [])
      .filter((att) => Boolean(att?.url?.trim()) && isFacebookImageAttachment(att))
      .slice(0, MAX_FACEBOOK_PHOTOS);

    if (images.length === 0) {
      return this.publishTextPost({
        pageId,
        accessToken,
        message,
        link: input.includeUrl ? input.customUrl?.trim() || null : null,
      });
    }

    if (images.length === 1) {
      return this.publishSinglePhotoPost({
        pageId,
        accessToken,
        message,
        attachment: images[0],
      });
    }

    return this.publishMultiPhotoPost({
      pageId,
      accessToken,
      message,
      attachments: images,
    });
  }

  private async publishTextPost(params: {
    pageId: string;
    accessToken: string;
    message: string;
    link: string | null;
  }): Promise<PublishResult> {
    if (!params.message && !params.link) {
      throw new FacebookPublishError('Nội dung bài viết Facebook không được để trống.', {
        isRetryable: false,
      });
    }

    const payload: Record<string, unknown> = {
      access_token: params.accessToken,
    };
    if (params.message) {
      payload.message = params.message;
    }
    if (params.link) {
      payload.link = params.link;
    }

    const data = await this.postJson<{ id?: string }>(
      `/${encodeURIComponent(params.pageId)}/feed`,
      payload,
      params.accessToken,
    );

    const externalPostId = data.id?.trim();
    if (!externalPostId) {
      throw new FacebookPublishError('Facebook Graph API /feed không trả về post id.', {
        isRetryable: true,
      });
    }

    const externalUrl =
      (await this.fetchPermalinkBestEffort(externalPostId, params.accessToken)) ??
      buildFacebookPostUrl(params.pageId, externalPostId);

    this.logger.log(`Published Facebook text post ${externalPostId} to page ${params.pageId}`);
    return {
      externalPostId,
      externalUrl,
    };
  }

  private async publishSinglePhotoPost(params: {
    pageId: string;
    accessToken: string;
    message: string;
    attachment: PostAttachment;
  }): Promise<PublishResult> {
    const data = await this.uploadPhoto({
      pageId: params.pageId,
      accessToken: params.accessToken,
      attachment: params.attachment,
      published: true,
      caption: params.message || undefined,
    });

    const externalPostId = (data.post_id || data.id || '').trim();
    if (!externalPostId) {
      throw new FacebookPublishError('Facebook Graph API /photos không trả về post id.', {
        isRetryable: true,
      });
    }

    const externalUrl =
      (await this.fetchPermalinkBestEffort(externalPostId, params.accessToken)) ??
      buildFacebookPostUrl(params.pageId, externalPostId);

    this.logger.log(
      `Published Facebook single-photo post ${externalPostId} to page ${params.pageId}`,
    );
    return {
      externalPostId,
      externalUrl,
    };
  }

  private async publishMultiPhotoPost(params: {
    pageId: string;
    accessToken: string;
    message: string;
    attachments: PostAttachment[];
  }): Promise<PublishResult> {
    const mediaFbids: string[] = [];

    for (const attachment of params.attachments) {
      const uploaded = await this.uploadPhoto({
        pageId: params.pageId,
        accessToken: params.accessToken,
        attachment,
        published: false,
      });

      const mediaFbid = uploaded.id?.trim();
      if (!mediaFbid) {
        throw new FacebookPublishError(
          `Facebook Graph API không trả về media_fbid cho ảnh ${attachment.filename || 'attachment'}.`,
          { isRetryable: true },
        );
      }
      mediaFbids.push(mediaFbid);
    }

    const payload: Record<string, unknown> = {
      attached_media: mediaFbids.map((media_fbid) => ({ media_fbid })),
      access_token: params.accessToken,
    };
    if (params.message) {
      payload.message = params.message;
    }

    const data = await this.postJson<{ id?: string }>(
      `/${encodeURIComponent(params.pageId)}/feed`,
      payload,
      params.accessToken,
    );

    const externalPostId = data.id?.trim();
    if (!externalPostId) {
      throw new FacebookPublishError(
        'Facebook Graph API /feed (multi-photo) không trả về post id.',
        { isRetryable: true },
      );
    }

    const externalUrl =
      (await this.fetchPermalinkBestEffort(externalPostId, params.accessToken)) ??
      buildFacebookPostUrl(params.pageId, externalPostId);

    this.logger.log(
      `Published Facebook multi-photo post (${mediaFbids.length} photos) ${externalPostId} to page ${params.pageId}`,
    );
    return {
      externalPostId,
      externalUrl,
    };
  }

  private async fetchPermalinkBestEffort(
    externalPostId: string,
    accessToken: string,
  ): Promise<string | null> {
    try {
      const url = `${this.graphBaseUrl}/${encodeURIComponent(externalPostId)}?fields=permalink_url,link&access_token=${encodeURIComponent(accessToken)}`;
      const response = await this.fetchFn(url, {
        method: 'GET',
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return null;
      const data = (await response.json().catch(() => ({}))) as {
        permalink_url?: string;
        link?: string;
      };
      return data.permalink_url?.trim() || data.link?.trim() || null;
    } catch {
      return null;
    }
  }

  private async uploadPhoto(params: {
    pageId: string;
    accessToken: string;
    attachment: PostAttachment;
    published: boolean;
    caption?: string;
  }): Promise<{ id?: string; post_id?: string }> {
    const endpoint = `/${encodeURIComponent(params.pageId)}/photos`;
    const candidateUrl = await this.resolveCandidateImageUrl(params.attachment.url);

    try {
      const payload: Record<string, unknown> = {
        url: candidateUrl,
        published: params.published,
        access_token: params.accessToken,
      };
      if (params.caption) {
        payload.caption = params.caption;
      }

      return await this.postJson<{ id?: string; post_id?: string }>(
        endpoint,
        payload,
        params.accessToken,
      );
    } catch (error) {
      if (!this.shouldFallbackToBinaryUpload(error)) {
        throw error;
      }

      this.logger.warn(
        `Facebook URL photo upload failed for ${params.attachment.filename || 'image'}; falling back to binary upload.`,
      );
      return this.uploadPhotoBinary({
        endpoint,
        accessToken: params.accessToken,
        attachment: params.attachment,
        published: params.published,
        caption: params.caption,
      });
    }
  }

  private async resolveCandidateImageUrl(rawUrl: string): Promise<string> {
    if (!this.mediaService) {
      return rawUrl;
    }
    try {
      const signed = await this.mediaService.signMediaUrl(rawUrl);
      return signed.url || rawUrl;
    } catch {
      return rawUrl;
    }
  }

  private shouldFallbackToBinaryUpload(error: unknown): boolean {
    if (!this.mediaService) {
      return false;
    }
    if (!(error instanceof FacebookPublishError)) {
      return false;
    }
    if (error.fbErrorCode !== undefined && URL_FETCH_FALLBACK_FB_CODES.has(error.fbErrorCode)) {
      return true;
    }
    // Also fallback on HTTP 400 where Graph API message indicates image download/retrieval failure
    if (
      error.statusCode === 400 &&
      /url|image|photo|download|retrieve|missing or invalid image/i.test(error.message)
    ) {
      return true;
    }
    return false;
  }

  private async uploadPhotoBinary(params: {
    endpoint: string;
    accessToken: string;
    attachment: PostAttachment;
    published: boolean;
    caption?: string;
  }): Promise<{ id?: string; post_id?: string }> {
    if (!this.mediaService) {
      throw new FacebookPublishError('MediaService chưa sẵn sàng để tải ảnh binary.', {
        isRetryable: false,
      });
    }

    let media;
    try {
      media = await this.mediaService.fetchMedia(params.attachment.url);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Không thể tải ảnh nguồn để upload lên Facebook';
      throw new FacebookPublishError(redactAccessToken(rawMsg, params.accessToken), {
        isRetryable: true,
      });
    }

    const formData = new FormData();
    const blob = new Blob([new Uint8Array(media.buffer)], {
      type: media.contentType || params.attachment.mime_type || 'image/jpeg',
    });
    const filename = params.attachment.filename?.trim() || media.filename || 'photo.jpg';
    formData.append('source', blob, filename);
    formData.append('published', params.published ? 'true' : 'false');
    formData.append('access_token', params.accessToken);
    if (params.caption) {
      formData.append('caption', params.caption);
    }

    return this.executeGraphRequest<{ id?: string; post_id?: string }>(
      params.endpoint,
      {
        method: 'POST',
        body: formData,
      },
      params.accessToken,
    );
  }

  private async postJson<T>(
    endpoint: string,
    payload: Record<string, unknown>,
    accessToken: string,
  ): Promise<T> {
    return this.executeGraphRequest<T>(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      accessToken,
    );
  }

  private async executeGraphRequest<T>(
    endpoint: string,
    init: RequestInit,
    accessToken: string,
  ): Promise<T> {
    const url = `${this.graphBaseUrl}${endpoint}`;
    let response: Response;

    try {
      response = await this.fetchFn(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'Lỗi kết nối tới Facebook Graph API';
      throw new FacebookPublishError(
        `Lỗi kết nối Facebook Graph API: ${redactAccessToken(rawMessage, accessToken)}`,
        { isRetryable: true },
      );
    }

    const rawBody = await response.text();
    let parsed: (T & FacebookGraphErrorBody) | null = null;
    try {
      parsed = rawBody ? (JSON.parse(rawBody) as T & FacebookGraphErrorBody) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok || parsed?.error) {
      const fbErr = parsed?.error;
      const rawErrMsg =
        fbErr?.message ||
        (rawBody ? rawBody.slice(0, 300) : `Facebook Graph API trả về lỗi HTTP ${response.status}`);
      const safeMessage = redactAccessToken(rawErrMsg, accessToken);
      const codeSuffix = fbErr?.code !== undefined ? ` (code ${fbErr.code})` : '';

      throw new FacebookPublishError(`Facebook API lỗi${codeSuffix}: ${safeMessage}`, {
        statusCode: response.status,
        fbErrorCode: fbErr?.code,
        fbErrorSubcode: fbErr?.error_subcode,
        isRetryable: isRetryableGraphError(response.status, fbErr?.code),
      });
    }

    if (!parsed) {
      throw new FacebookPublishError('Facebook Graph API trả về phản hồi rỗng không hợp lệ.', {
        statusCode: response.status,
        isRetryable: true,
      });
    }

    return parsed;
  }
}
