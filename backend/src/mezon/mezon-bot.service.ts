import {
  forwardRef,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { type ApiMessageMention, type ChannelMessage, MezonClient } from 'mezon-sdk';
import { describeError } from '../common/errors';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { PostsService } from '../posts/posts.service';
import type { PostAttachment } from '../posts/posts.types';
import {
  appendCdnSignature,
  dedupeParsedAttachments,
  type ParsedAttachment,
  parseRawAttachments,
  resolveParsedAttachments,
} from './attachment-url';

export interface AlarmReminderPayload {
  channelId: string;
  targetMezonUserId: string;
  targetDisplayName: string;
  postId: string;
  previewText: string;
}

export interface FixedAlarmDmPayload {
  targetMezonUserId: string;
  targetUsername: string;
  alarmTime: string;
  note?: string | null;
}

export interface PublishFailureAlertPayload {
  channelId: string;
  authorMezonId: string;
  authorName: string;
  postId: string;
  platform: string;
  retryCount: number;
  errorMessage: string;
}

export interface TokenRefreshAlertPayload {
  platform: string;
  accountName: string;
  externalId: string;
  tokenExpiresAt: Date | null;
  errorMessage: string;
  targetMezonUserIds?: string[];
}

interface CachedChannelMessage {
  text: string;
  attachments: PostAttachment[];
}

interface CachedCdnSignature {
  signature: string;
  expiresAt: number;
  fetchedAt: number;
}

interface PendingCoalescedEvent {
  event: ChannelMessage;
  timer: ReturnType<typeof setTimeout>;
}

interface MessageReferenceLike {
  message_ref_id?: string;
  message_id?: string;
  id?: string;
  ref_id?: string;
  channel_id?: string;
  has_attachment?: boolean;
  content?: unknown;
  attachments?: ChannelMessage['attachments'];
  message_sender_id?: string;
  message_sender_clan_nick?: string;
  message_sender_display_name?: string;
  message_sender_username?: string;
  [key: string]: unknown;
}

interface ChannelLike {
  messages: {
    fetch: (messageId: string) => Promise<Record<string, unknown> | null | undefined>;
    delete?: (messageId: string) => unknown;
  };
  send: (content: { t: string }, mentions?: ApiMessageMention[]) => Promise<unknown>;
}

const MAX_RECENT_MESSAGES = 2000;
const MAX_PROCESSED_MESSAGES = 2000;
const PROCESSED_TTL_MS = 10 * 60_000;
const MESSAGE_SETTLE_MS = 1200;
const SDK_FETCH_TIMEOUT_MS = 5000;
const REPLY_RETRY_ATTEMPTS = 2;
const REPLY_RETRY_DELAY_MS = 300;
const MAX_PARENT_CHAIN_DEPTH = 3;
const CDN_SIG_FALLBACK_TTL_MS = 30 * 60_000;
const CDN_SIG_SAFETY_MARGIN_MS = 5 * 60_000;
const CDN_SIG_FORCE_REFRESH_COOLDOWN_MS = 10_000;
const USER_AVATAR_CACHE_TTL_MS = 24 * 60 * 60_000;

@Injectable()
export class MezonBotService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MezonBotService.name);
  private readonly recentMessages = new Map<string, CachedChannelMessage>();
  private readonly pendingEvents = new Map<string, PendingCoalescedEvent>();
  private readonly processedMessages = new Map<string, number>();
  private readonly cdnSignatureCache = new Map<string, CachedCdnSignature>();
  private readonly inFlightSignatures = new Map<string, Promise<string | null>>();
  private readonly userAvatarCache = new Map<string, { url: string | null; expiresAt: number }>();
  private client: MezonClient | null = null;
  private isConnected = false;
  private settleWindowMs = MESSAGE_SETTLE_MS;
  private retryDelayMs = REPLY_RETRY_DELAY_MS;
  private fetchImpl: typeof fetch = fetch;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(forwardRef(() => PostsService)) private readonly postsService: PostsService,
  ) { }

  onApplicationBootstrap(): void {
    if (!this.config.mezon.botId || !this.config.mezon.token) {
      this.logger.warn(
        'MEZON_BOT_ID / MEZON_TOKEN not configured; skipping Mezon WebSocket connection.',
      );
      return;
    }
    void this.connect();
  }

  onModuleDestroy(): void {
    for (const pending of this.pendingEvents.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingEvents.clear();
    this.cdnSignatureCache.clear();
    this.inFlightSignatures.clear();

    try {
      this.client?.closeSocket();
      this.isConnected = false;
      this.logger.log('Disconnected from Mezon');
    } catch (error) {
      this.logger.warn(`Mezon disconnect did not complete cleanly: ${describeError(error)}`);
    }
  }

  private async connect(): Promise<void> {
    const { botId, token, host, port } = this.config.mezon;
    const client = new MezonClient({ botId, token, host, port, useSSL: true });
    this.client = client;
    this.cdnSignatureCache.clear();
    this.inFlightSignatures.clear();

    client.onChannelMessage((event) => {
      this.captureAvatarFromEvent(event);
      this.enqueueChannelMessage(event);
    });

    try {
      await client.login();
      this.isConnected = true;
      this.logger.log('Connected to Mezon Bot and listening for new channel messages');
    } catch (error) {
      this.logger.error(`Failed to connect Mezon Bot: ${describeError(error)}`);
    }
  }

  /**
   * Stage 0: Coalesce split ChannelMessage events sharing the same message_id
   * within the settle window (1200ms) so text, attachments, and references merge cleanly.
   */
  enqueueChannelMessage(event: ChannelMessage): void {
    if (event.sender_id === this.config.mezon.botId) return;

    const allowlist = this.config.mezon.listenChannelIds;
    if (allowlist.length > 0 && !allowlist.includes(event.channel_id)) return;

    const rawText = typeof event.content?.t === 'string' ? event.content.t.trim() : '';
    const directAttachments = this.extractDirectAttachments(event.attachments);
    const incomingId = event.message_id || event.id;
    this.rememberIncomingMessage(incomingId, rawText, directAttachments);

    if (!incomingId) {
      void this.handleChannelMessage(event);
      return;
    }

    if (this.hasRecentlyProcessed(incomingId)) {
      return;
    }

    const existing = this.pendingEvents.get(incomingId);
    if (existing) {
      clearTimeout(existing.timer);
      const merged = this.mergeMessageEvents(existing.event, event);
      const timer = setTimeout(() => {
        void this.flushCoalescedEvent(incomingId);
      }, this.settleWindowMs);
      this.pendingEvents.set(incomingId, { event: merged, timer });
      return;
    }

    const timer = setTimeout(() => {
      void this.flushCoalescedEvent(incomingId);
    }, this.settleWindowMs);
    this.pendingEvents.set(incomingId, { event, timer });
  }

  private async flushCoalescedEvent(messageId: string): Promise<void> {
    const pending = this.pendingEvents.get(messageId);
    if (!pending) return;
    this.pendingEvents.delete(messageId);

    if (this.hasRecentlyProcessed(messageId)) {
      return;
    }
    this.markProcessed(messageId);

    await this.handleChannelMessage(pending.event);
  }

  private mergeMessageEvents(previous: ChannelMessage, next: ChannelMessage): ChannelMessage {
    const mergedAttachments = this.dedupeRawAttachments([
      ...(previous.attachments ?? []),
      ...(next.attachments ?? []),
    ]);

    const prevText = typeof previous.content?.t === 'string' ? previous.content.t.trim() : '';
    const nextText = typeof next.content?.t === 'string' ? next.content.t.trim() : '';
    const mergedContent = {
      ...(previous.content ?? {}),
      ...(next.content ?? {}),
      t: nextText || prevText,
    };

    const nextRefs = this.parseReferencesList(next.references);
    const mergedReferences = nextRefs.length > 0 ? next.references : previous.references;
    const mergedMentions =
      (next.mentions?.length ?? 0) > 0 ? next.mentions : previous.mentions;
    const hasNextEmbedded =
      next.referenced_message instanceof Uint8Array
        ? next.referenced_message.length > 0
        : Boolean(next.referenced_message);
    const mergedReferencedMessage = hasNextEmbedded
      ? next.referenced_message
      : previous.referenced_message;

    return {
      ...previous,
      ...next,
      content: mergedContent,
      attachments: mergedAttachments,
      references: mergedReferences,
      mentions: mergedMentions,
      referenced_message: mergedReferencedMessage,
    } as ChannelMessage;
  }

  async handleChannelMessage(event: ChannelMessage): Promise<void> {
    if (event.sender_id === this.config.mezon.botId) return;

    const allowlist = this.config.mezon.listenChannelIds;
    if (allowlist.length > 0 && !allowlist.includes(event.channel_id)) return;

    const rawText = typeof event.content?.t === 'string' ? event.content.t.trim() : '';
    const directAttachments = this.extractDirectAttachments(event.attachments);
    this.rememberIncomingMessage(event.message_id || event.id, rawText, directAttachments);

    const extracted = this.extractCommandContent(rawText);
    if (extracted === null) return;

    const references = this.parseReferencesList(event.references);
    const primaryRef = references[0];
    const referenceId = this.extractReferenceId(primaryRef);
    if (primaryRef && referenceId) {
      await this.handleReplyPostCommand(event, primaryRef, referenceId, extracted);
      return;
    }

    const rawContent = extracted;
    let attachments = directAttachments;

    if (attachments.length > 0) {
      const signature = await this.getCdnSignature(event.channel_id);
      if (signature) {
        attachments = attachments.map((att) => ({
          ...att,
          url: appendCdnSignature(att.url, signature),
        }));
      }
    } else {
      const fallbackParsed = parseRawAttachments(event.content, event.channel_id);
      if (fallbackParsed.length > 0) {
        const signature = await this.getCdnSignature(event.channel_id);
        attachments = await resolveParsedAttachments(fallbackParsed, {
          signature,
          channelId: event.channel_id,
          fetchImpl: this.fetchImpl,
        });
      }
    }

    // Ignore empty messages (no text and no attachments)
    if (!rawContent && attachments.length === 0) return;

    const mezonMessageId = event.message_id || event.id;
    if (!mezonMessageId) return;

    const authorName = event.clan_nick || event.display_name || event.username || event.sender_id;

    try {
      const result = await this.postsService.ingestFromMezon({
        mezonMessageId,
        mezonChannelId: event.channel_id,
        authorMezonId: event.sender_id,
        authorName,
        authorAvatarUrl: this.extractAvatarFromEvent(event),
        rawContent,
        attachments,
      });
      await this.sendPostEphemeralFeedback(event, {
        status: result.created ? 'saved' : 'duplicate_id',
        postId: result.post?.id ?? '',
        isDuplicateContent: Boolean(result.post?.isDuplicate),
        attachmentCount: attachments.length,
      });
    } catch (error) {
      this.logger.error(`Failed to save Mezon message ${mezonMessageId}: ${describeError(error)}`);
      await this.sendPostEphemeralFeedback(event, { status: 'error' });
    }
  }

  /**
   * Stage 1–4: 5-Layer Replied Discovery + CDN Signature + HEAD Probing.
   */
  private async handleReplyPostCommand(
    event: ChannelMessage,
    ref: MessageReferenceLike,
    referenceId: string,
    commandRestText: string,
  ): Promise<void> {
    const targetChannelId = ref.channel_id || event.channel_id;
    const attachmentExpected = ref.has_attachment === true;

    const discoveredDirect: PostAttachment[] = [];
    const discoveredParsed: ParsedAttachment[] = [];
    let resolvedText = '';

    const absorbText = (candidate: string) => {
      if (!resolvedText && candidate.trim()) {
        resolvedText = candidate.trim();
      }
    };

    // Layer 0: Local immune cache (preserves Event 1 attachments wiped by presign_finish)
    const recentOriginal = this.recentMessages.get(referenceId);
    if (recentOriginal) {
      absorbText(recentOriginal.text);
      discoveredDirect.push(...recentOriginal.attachments);
    }

    // Layer 1: Fetch from SDK channel messages
    let fetchedSource: Record<string, unknown> | null = null;
    if (this.client && this.isConnected) {
      fetchedSource = await this.fetchChannelMessage(targetChannelId, referenceId, false);
      if (fetchedSource) {
        absorbText(this.extractTextFromSource(fetchedSource));
        const directFromFetched = this.extractDirectAttachments(
          fetchedSource.attachments as ChannelMessage['attachments'],
        );
        if (directFromFetched.length > 0) {
          discoveredDirect.push(...directFromFetched);
        } else {
          discoveredParsed.push(...parseRawAttachments(fetchedSource, targetChannelId));
        }
      }
    }

    // Layer 2: Embedded payload (msg.referenced_message Protobuf/Object or msg.reply_to)
    const embeddedSources = [
      event.referenced_message,
      (event as unknown as Record<string, unknown>).reply_to,
    ];
    for (const embedded of embeddedSources) {
      const decoded = this.decodeEmbeddedMessage(embedded);
      if (!decoded) continue;
      absorbText(this.extractTextFromSource(decoded));
      const directFromEmbedded = this.extractDirectAttachments(
        decoded.attachments as ChannelMessage['attachments'],
      );
      if (directFromEmbedded.length > 0) {
        discoveredDirect.push(...directFromEmbedded);
      } else {
        discoveredParsed.push(...parseRawAttachments(decoded, targetChannelId));
      }
    }

    // Layer 3: Direct parse from reference object (including ref.content presign_finish)
    absorbText(this.extractReferencedText(ref.content));
    const directFromRef = this.extractDirectAttachments(ref.attachments);
    if (directFromRef.length > 0) {
      discoveredDirect.push(...directFromRef);
    } else if (discoveredDirect.length === 0) {
      discoveredParsed.push(...parseRawAttachments(ref, targetChannelId));
    }

    // Layer 4: Cache-bust retry if attachments still missing when has_attachment === true
    if (
      discoveredDirect.length === 0 &&
      discoveredParsed.length === 0 &&
      attachmentExpected &&
      this.client &&
      this.isConnected
    ) {
      for (let attempt = 0; attempt < REPLY_RETRY_ATTEMPTS; attempt += 1) {
        await this.sleep(this.retryDelayMs);
        const refetched = await this.fetchChannelMessage(targetChannelId, referenceId, true);
        if (!refetched) continue;
        fetchedSource = refetched;
        absorbText(this.extractTextFromSource(refetched));
        const retryDirect = this.extractDirectAttachments(
          refetched.attachments as ChannelMessage['attachments'],
        );
        if (retryDirect.length > 0) {
          discoveredDirect.push(...retryDirect);
          break;
        }
        const retryParsed = parseRawAttachments(refetched, targetChannelId);
        if (retryParsed.length > 0) {
          discoveredParsed.push(...retryParsed);
          break;
        }
      }
    }

    // Layer 5: Deep Parent Chain Scan (up to 3 levels when replying to a reply chain)
    if (discoveredDirect.length === 0 && discoveredParsed.length === 0) {
      const visitedIds = new Set<string>([referenceId]);
      let currentObj: Record<string, unknown> | null = fetchedSource ?? ref;

      for (let depth = 0; depth < MAX_PARENT_CHAIN_DEPTH && currentObj; depth += 1) {
        const parentRef = this.extractParentReference(currentObj);
        if (!parentRef) break;

        const parentId = this.extractReferenceId(parentRef);
        if (parentId && visitedIds.has(parentId)) break;
        if (parentId) visitedIds.add(parentId);

        const parentChannelId =
          (typeof parentRef.channel_id === 'string' && parentRef.channel_id) || targetChannelId;

        const inlineDirect = this.extractDirectAttachments(parentRef.attachments);
        if (inlineDirect.length > 0) {
          discoveredDirect.push(...inlineDirect);
          break;
        }
        const inlineParsed = parseRawAttachments(parentRef, parentChannelId);
        if (inlineParsed.length > 0) {
          discoveredParsed.push(...inlineParsed);
          break;
        }

        let parentSource: Record<string, unknown> | null = null;
        if (parentId) {
          const cachedParent = this.recentMessages.get(parentId);
          if (cachedParent && cachedParent.attachments.length > 0) {
            discoveredDirect.push(...cachedParent.attachments);
            break;
          }
          if (this.client && this.isConnected) {
            parentSource = await this.fetchChannelMessage(parentChannelId, parentId, false);
            if (parentSource) {
              const fetchedDirect = this.extractDirectAttachments(
                parentSource.attachments as ChannelMessage['attachments'],
              );
              if (fetchedDirect.length > 0) {
                discoveredDirect.push(...fetchedDirect);
                break;
              }
              const fetchedParsed = parseRawAttachments(parentSource, parentChannelId);
              if (fetchedParsed.length > 0) {
                discoveredParsed.push(...fetchedParsed);
                break;
              }
            }
          }
        }

        currentObj = parentSource ?? parentRef;
      }
    }

    // Stage 3 & 4: Resolve attachments with CDN signature + HEAD probing if needed
    let attachments: PostAttachment[] = [];
    const replyEventDirect = this.extractDirectAttachments(event.attachments);

    if (discoveredDirect.length > 0) {
      const signature = await this.getCdnSignature(targetChannelId);
      attachments = this.dedupePostAttachments(
        discoveredDirect.map((att) => ({
          ...att,
          url: signature ? appendCdnSignature(att.url, signature) : att.url,
        })),
      );
    } else if (discoveredParsed.length > 0) {
      const signature = await this.getCdnSignature(targetChannelId);
      attachments = await resolveParsedAttachments(dedupeParsedAttachments(discoveredParsed), {
        signature,
        channelId: targetChannelId,
        fetchImpl: this.fetchImpl,
      });
    } else if (replyEventDirect.length > 0) {
      const signature = await this.getCdnSignature(event.channel_id);
      attachments = this.dedupePostAttachments(
        replyEventDirect.map((att) => ({
          ...att,
          url: signature ? appendCdnSignature(att.url, signature) : att.url,
        })),
      );
    }

    const rawContent = resolvedText || commandRestText;
    if (!rawContent && attachments.length === 0) return;

    const authorMezonId = ref.message_sender_id || event.sender_id;
    const authorName =
      ref.message_sender_clan_nick ||
      ref.message_sender_display_name ||
      ref.message_sender_username ||
      authorMezonId;

    try {
      const result = await this.postsService.ingestFromMezon({
        mezonMessageId: referenceId,
        mezonChannelId: targetChannelId,
        authorMezonId,
        authorName,
        authorAvatarUrl: await this.getUserAvatarUrl(authorMezonId),
        rawContent,
        attachments,
      });
      await this.sendPostEphemeralFeedback(event, {
        status: result.created ? 'saved' : 'duplicate_id',
        postId: result.post?.id ?? '',
        isDuplicateContent: Boolean(result.post?.isDuplicate),
        attachmentCount: attachments.length,
      });
    } catch (error) {
      this.logger.error(
        `Failed to save replied Mezon message ${referenceId}: ${describeError(error)}`,
      );
      await this.sendPostEphemeralFeedback(event, { status: 'error' });
    }
  }

  private async sendPostEphemeralFeedback(
    event: ChannelMessage,
    outcome:
      | {
        status: 'saved' | 'duplicate_id';
        postId: string;
        isDuplicateContent: boolean;
        attachmentCount: number;
      }
      | { status: 'error' },
  ): Promise<void> {
    if (!this.client || !this.isConnected) return;

    let message: string;
    if (outcome.status === 'error') {
      message = '❌ Không thể lưu bài viết lúc này, vui lòng thử lại sau.';
    } else {
      const previewUrl = `${this.config.appPublicUrl}/posts/${outcome.postId}`;
      if (outcome.status === 'duplicate_id') {
        message = `ℹ️ Bài viết này đã được lưu trước đó rồi.\n🔗 Preview & Đăng lên X: ${previewUrl}`;
      } else if (outcome.isDuplicateContent) {
        message = `⚠️ Đã lưu bài viết vào hàng đợi X (nội dung nghi trùng lặp với bài trước đó).\n🔗 Xem & sửa: ${previewUrl}`;
      } else {
        const attachmentNote =
          outcome.attachmentCount > 0 ? ` (${outcome.attachmentCount} tệp đính kèm)` : '';
        message = `✅ Đã lưu bài viết vào hàng đợi đăng X${attachmentNote}!\n🔗 Preview & Đăng lên X: ${previewUrl}`;
      }
    }

    try {
      const channel = await this.client.channels.fetch(event.channel_id);
      if (typeof channel?.sendEphemeral !== 'function') return;
      await channel.sendEphemeral(event.sender_id, { t: message }, event.message_id || event.id);
    } catch (error) {
      this.logger.warn(`Failed to send ephemeral feedback: ${describeError(error)}`);
    }
  }

  /**
   * Fetch and cache per-channel CDN signature via client.generateCDNSignature({ channel_id }).
   */
  async getCdnSignature(channelId: string, forceRefresh = false): Promise<string | null> {
    const trimmedChannelId = channelId?.trim();
    if (!trimmedChannelId || !this.client || !this.isConnected) {
      return null;
    }

    const now = Date.now();
    const cached = this.cdnSignatureCache.get(trimmedChannelId);
    if (cached && cached.expiresAt > now) {
      if (!forceRefresh || now - cached.fetchedAt < CDN_SIG_FORCE_REFRESH_COOLDOWN_MS) {
        return cached.signature;
      }
    }

    // Deduplicate concurrent signature requests for the same channelId (e.g. 10 images failing at once)
    const inFlight = this.inFlightSignatures.get(trimmedChannelId);
    if (inFlight) {
      return inFlight;
    }

    const generateFn = (
      this.client as unknown as {
        generateCDNSignature?: (body: { channel_id: string }) => Promise<{ signature?: string }>;
      }
    ).generateCDNSignature;

    if (typeof generateFn !== 'function') {
      return null;
    }

    const requestPromise = (async (): Promise<string | null> => {
      try {
        const response = await this.withTimeout(
          generateFn.call(this.client, { channel_id: trimmedChannelId }),
          SDK_FETCH_TIMEOUT_MS,
        );
        const signature = response?.signature?.trim();
        if (!signature) return null;

        const fetchedAt = Date.now();
        const expiresAt = this.computeSignatureExpiry(signature);
        this.cdnSignatureCache.set(trimmedChannelId, { signature, expiresAt, fetchedAt });
        return signature;
      } catch (error) {
        this.logger.warn(
          `Failed to generate CDN signature for channel ${trimmedChannelId}: ${describeError(error)}`,
        );
        return null;
      }
    })();

    this.inFlightSignatures.set(trimmedChannelId, requestPromise);
    void requestPromise.finally(() => {
      if (this.inFlightSignatures.get(trimmedChannelId) === requestPromise) {
        this.inFlightSignatures.delete(trimmedChannelId);
      }
    });
    return requestPromise;
  }

  private computeSignatureExpiry(signature: string): number {
    const match = /^(\d{10,})-/.exec(signature);
    if (match) {
      const tsSeconds = Number(match[1]);
      if (Number.isFinite(tsSeconds)) {
        const tsMs = tsSeconds > 1e12 ? tsSeconds : tsSeconds * 1000;
        const candidate = tsMs - CDN_SIG_SAFETY_MARGIN_MS;
        if (candidate > Date.now()) {
          return candidate;
        }
      }
    }
    return Date.now() + CDN_SIG_FALLBACK_TTL_MS;
  }

  private async fetchChannelMessage(
    channelId: string,
    messageId: string,
    bustCache: boolean,
  ): Promise<Record<string, unknown> | null> {
    if (!this.client || !this.isConnected) return null;
    try {
      const channel = (await this.withTimeout(
        this.client.channels.fetch(channelId),
        SDK_FETCH_TIMEOUT_MS,
      )) as unknown as ChannelLike | null;
      if (!channel?.messages?.fetch) return null;
      if (bustCache && typeof channel.messages.delete === 'function') {
        channel.messages.delete(messageId);
      }
      const message = await this.withTimeout(
        channel.messages.fetch(messageId),
        SDK_FETCH_TIMEOUT_MS,
      );
      return (message as Record<string, unknown>) ?? null;
    } catch {
      return null;
    }
  }

  private decodeEmbeddedMessage(embedded: unknown): Record<string, unknown> | null {
    if (!embedded) return null;

    if (embedded instanceof Uint8Array || Buffer.isBuffer(embedded)) {
      if (embedded.length === 0) return null;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const apiModule = require('mezon-sdk/dist/cjs/api/api') as {
          ChannelMessage?: { decode: (input: Uint8Array) => Record<string, unknown> };
        };
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const utilsModule = require('mezon-sdk/dist/cjs/utils') as {
          decodeAttachments?: (raw: unknown) => { attachments?: ChannelMessage['attachments'] };
        };

        const decoded = apiModule.ChannelMessage?.decode(embedded);
        if (!decoded) return null;

        const decodedAttachments =
          typeof utilsModule.decodeAttachments === 'function'
            ? (utilsModule.decodeAttachments(decoded.attachments)?.attachments ?? [])
            : [];

        return {
          ...decoded,
          attachments: decodedAttachments,
        };
      } catch {
        return null;
      }
    }

    if (typeof embedded === 'string') {
      const trimmed = embedded.trim();
      if (!trimmed.startsWith('{')) return null;
      try {
        const parsed = JSON.parse(trimmed);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }

    if (typeof embedded === 'object') {
      return embedded as Record<string, unknown>;
    }

    return null;
  }

  private parseReferencesList(rawRefs: unknown): MessageReferenceLike[] {
    if (Array.isArray(rawRefs)) {
      return rawRefs.filter(
        (item): item is MessageReferenceLike => Boolean(item) && typeof item === 'object',
      );
    }
    if (typeof rawRefs === 'string') {
      const trimmed = rawRefs.trim();
      if (!trimmed) return [];
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item): item is MessageReferenceLike => Boolean(item) && typeof item === 'object',
          );
        }
      } catch {
        return [];
      }
    }
    return [];
  }

  private extractReferenceId(ref: MessageReferenceLike | undefined): string {
    if (!ref) return '';
    const candidate = ref.message_ref_id || ref.message_id || ref.id || ref.ref_id;
    return typeof candidate === 'string' && candidate.trim() && candidate.trim() !== '0'
      ? candidate.trim()
      : '';
  }

  private extractParentReference(obj: Record<string, unknown>): MessageReferenceLike | null {
    const refs = this.parseReferencesList(obj.references);
    if (refs.length > 0) return refs[0];

    const single = obj.reference ?? obj.reply_to;
    if (single && typeof single === 'object') {
      return single as MessageReferenceLike;
    }

    if (obj.referenced_message) {
      const decoded = this.decodeEmbeddedMessage(obj.referenced_message);
      if (decoded) return decoded as MessageReferenceLike;
    }

    return null;
  }

  private extractTextFromSource(source: Record<string, unknown>): string {
    const content = source.content;
    if (content && typeof content === 'object' && 't' in content) {
      return this.extractReferencedText((content as { t?: unknown }).t);
    }
    return this.extractReferencedText(content);
  }

  private rememberIncomingMessage(
    messageId: string | undefined,
    text: string,
    attachments: PostAttachment[],
  ): void {
    if (!messageId) return;

    const existing = this.recentMessages.get(messageId);
    const mergedText = text || existing?.text || '';
    // Never let a follow-up presign_finish event with empty attachments wipe out earlier attachments
    const mergedAttachments =
      attachments.length > 0 ? attachments : (existing?.attachments ?? []);

    if (!mergedText && mergedAttachments.length === 0) return;

    if (existing) {
      this.recentMessages.delete(messageId);
    }
    this.recentMessages.set(messageId, {
      text: mergedText,
      attachments: mergedAttachments,
    });

    if (this.recentMessages.size > MAX_RECENT_MESSAGES) {
      const oldestKey = this.recentMessages.keys().next().value;
      if (oldestKey !== undefined) {
        this.recentMessages.delete(oldestKey);
      }
    }
  }

  private hasRecentlyProcessed(messageId: string): boolean {
    const now = Date.now();
    const seenAt = this.processedMessages.get(messageId);
    if (seenAt === undefined) return false;
    if (now - seenAt > PROCESSED_TTL_MS) {
      this.processedMessages.delete(messageId);
      return false;
    }
    return true;
  }

  private markProcessed(messageId: string): void {
    this.processedMessages.set(messageId, Date.now());
    if (this.processedMessages.size > MAX_PROCESSED_MESSAGES) {
      const oldestKey = this.processedMessages.keys().next().value;
      if (oldestKey !== undefined) {
        this.processedMessages.delete(oldestKey);
      }
    }
  }

  private dedupeRawAttachments(
    rawList: NonNullable<ChannelMessage['attachments']>,
  ): NonNullable<ChannelMessage['attachments']> {
    const seen = new Set<string>();
    const result: NonNullable<ChannelMessage['attachments']> = [];
    for (const att of rawList) {
      if (!att) continue;
      const key = att.url?.trim() || att.filename?.trim() || JSON.stringify(att);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(att);
    }
    return result;
  }

  private dedupePostAttachments(items: PostAttachment[]): PostAttachment[] {
    const byUrl = new Map<string, PostAttachment>();
    for (const item of items) {
      if (!item.url) continue;
      if (!byUrl.has(item.url)) {
        byUrl.set(item.url, item);
      }
    }
    return Array.from(byUrl.values());
  }

  private extractDirectAttachments(rawAttachments: ChannelMessage['attachments']): PostAttachment[] {
    return (rawAttachments ?? [])
      .filter(
        (att): att is typeof att & { url: string } =>
          typeof att?.url === 'string' && att.url.trim().length > 0,
      )
      .map((att) => ({
        url: att.url.trim(),
        mime_type: att.filetype?.trim() || 'application/octet-stream',
        filename: att.filename?.trim() || 'attachment',
      }));
  }

  private extractReferencedText(rawRefContent: unknown): string {
    if (typeof rawRefContent !== 'string') {
      return '';
    }
    const trimmed = rawRefContent.trim();
    if (!trimmed) return '';

    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as { t?: unknown };
        if (typeof parsed?.t === 'string') {
          return parsed.t.trim();
        }
      } catch {
        // Not valid JSON; treat as plain text
      }
    }

    return trimmed;
  }

  private extractCommandContent(rawText: string): string | null {
    const prefix = this.config.mezon.commandPrefix.trim();
    if (!prefix) {
      return rawText;
    }

    if (rawText.length < prefix.length) {
      return null;
    }

    const head = rawText.slice(0, prefix.length);
    if (head.toLowerCase() !== prefix.toLowerCase()) {
      return null;
    }

    const rest = rawText.slice(prefix.length);
    // Require exact command boundary (end of string or whitespace) so "!posting" is not matched
    if (rest.length > 0 && !/^\s/.test(rest)) {
      return null;
    }

    return rest.trim();
  }

  private withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Operation timed out')), timeoutMs);
      promise
        .then((value) => {
          clearTimeout(timer);
          resolve(value);
        })
        .catch((error: unknown) => {
          clearTimeout(timer);
          reject(error);
        });
    });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async sendAlarmReminder(payload: AlarmReminderPayload): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.warn(
        `Mezon is not connected; cannot send alarm reminder for post ${payload.postId}`,
      );
      return false;
    }

    const previewUrl = `${this.config.appPublicUrl}/posts/${payload.postId}`;
    const mentionLabel = `@${payload.targetDisplayName || payload.targetMezonUserId}`;
    const snippet =
      payload.previewText.length > 100
        ? `${payload.previewText.slice(0, 97)}...`
        : payload.previewText;

    const prefix = '⏰ Nhắc lịch đăng bài lên X: ';
    const text = `${prefix}${mentionLabel}\n📝 ${snippet}\n🔗 Preview & Đăng lên X: ${previewUrl}`;

    const mentionStart = prefix.length;
    const mentionEnd = mentionStart + mentionLabel.length;
    const mentions: ApiMessageMention[] = [
      {
        user_id: payload.targetMezonUserId,
        s: mentionStart,
        e: mentionEnd,
      },
    ];

    try {
      const channel = await this.client.channels.fetch(payload.channelId);
      await channel.send({ t: text }, mentions);
      this.logger.log(
        `Sent Mezon alarm reminder to ${payload.targetMezonUserId} for post ${payload.postId}`,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send Mezon alarm reminder (post=${payload.postId}): ${describeError(error)}`,
      );
      return false;
    }
  }

  private extractAvatarFromEvent(event: ChannelMessage): string | null {
    const raw = event as unknown as {
      clan_avatar?: unknown;
      avatar?: unknown;
      avartar?: unknown;
    };
    const candidates = [raw.clan_avatar, raw.avatar, raw.avartar];
    return (
      candidates.find(
        (val): val is string =>
          typeof val === 'string' && /^https?:\/\//i.test(val.trim()),
      )?.trim() ?? null
    );
  }

  private captureAvatarFromEvent(event: ChannelMessage): void {
    const senderId = event.sender_id?.trim();
    if (!senderId) return;
    const resolved = this.extractAvatarFromEvent(event);
    if (resolved) {
      const prev = this.userAvatarCache.get(senderId);
      this.userAvatarCache.set(senderId, {
        url: resolved,
        expiresAt: Date.now() + USER_AVATAR_CACHE_TTL_MS,
      });
      if (!prev || prev.url !== resolved) {
        void this.postsService.syncAuthorAvatar(senderId, resolved);
      }
    }
  }

  async getUserAvatarUrl(mezonUserId: string): Promise<string | null> {
    const trimmedId = mezonUserId?.trim();
    if (!trimmedId) return null;

    const now = Date.now();
    const cached = this.userAvatarCache.get(trimmedId);
    if (cached && cached.expiresAt > now) {
      return cached.url;
    }

    if (!this.client || !this.isConnected) {
      return null;
    }

    const user = this.client.users?.get?.(trimmedId);
    const raw = user as unknown as
      | {
        clan_avatar?: unknown;
        avartar?: unknown;
        avatar?: unknown;
        avatar_url?: unknown;
      }
      | undefined;

    const candidates = [raw?.clan_avatar, raw?.avartar, raw?.avatar, raw?.avatar_url];
    const resolved =
      candidates.find(
        (val): val is string =>
          typeof val === 'string' && /^https?:\/\//i.test(val.trim()),
      )?.trim() ?? null;

    if (resolved) {
      this.userAvatarCache.set(trimmedId, {
        url: resolved,
        expiresAt: now + USER_AVATAR_CACHE_TTL_MS,
      });
    }
    return resolved;
  }

  async sendFixedAlarmDm(payload: FixedAlarmDmPayload): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.warn(
        `Mezon is not connected; cannot send fixed alarm DM to ${payload.targetMezonUserId}`,
      );
      return false;
    }

    const noteLine = payload.note?.trim()
      ? `\n📝 ${payload.note.trim()}`
      : '\n📝 Hãy kiểm tra danh sách bài viết đang chờ trên Dashboard.';
    const text = `⏰ Nhắc lịch đăng bài cố định (${payload.alarmTime}) dành cho @${payload.targetUsername}${noteLine}\n🔗 Mở Dashboard: ${this.config.appPublicUrl}`;

    try {
      const user = await this.client.users.fetch(payload.targetMezonUserId);
      if (!user) {
        this.logger.warn(`Mezon user ${payload.targetMezonUserId} not found for DM`);
        return false;
      }
      await user.sendDM({ t: text });
      this.logger.log(
        `Sent fixed alarm DM to ${payload.targetUsername} (${payload.targetMezonUserId}) at ${payload.alarmTime}`,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send fixed alarm DM to ${payload.targetMezonUserId}: ${describeError(error)}`,
      );
      return false;
    }
  }

  async sendPublishFailureAlert(payload: PublishFailureAlertPayload): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.warn(
        `Mezon is not connected; cannot send publish failure alert for post ${payload.postId} (${payload.platform})`,
      );
      return false;
    }

    const previewUrl = `${this.config.appPublicUrl}/posts/${payload.postId}`;
    const platformLabel = payload.platform.toUpperCase();
    const cleanError =
      payload.errorMessage.length > 240
        ? `${payload.errorMessage.slice(0, 237)}...`
        : payload.errorMessage;
    const mentionLabel = `@${payload.authorName || payload.authorMezonId}`;
    const text =
      `🚨 Đăng bài tự động lên ${platformLabel} thất bại (sau ${payload.retryCount} lần thử) ${mentionLabel}\n` +
      `❌ Lý do: ${cleanError}\n` +
      `🔗 Kiểm tra & bấm Retry: ${previewUrl}`;

    try {
      const channel = await this.client.channels.fetch(payload.channelId);
      if (channel) {
        const mentionStart = text.indexOf(mentionLabel);
        await channel.send(
          { t: text },
          mentionStart >= 0 && payload.authorMezonId
            ? [
                {
                  user_id: payload.authorMezonId,
                  s: mentionStart,
                  e: mentionStart + mentionLabel.length,
                },
              ]
            : undefined,
        );
        this.logger.log(
          `Sent publish failure alert to channel ${payload.channelId} for post ${payload.postId} (${payload.platform})`,
        );
        return true;
      }
    } catch (error) {
      this.logger.warn(
        `Channel alert failed for post ${payload.postId}, falling back to DM: ${describeError(error)}`,
      );
    }

    try {
      const user = await this.client.users.fetch(payload.authorMezonId);
      if (!user) return false;
      await user.sendDM({ t: text });
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send publish failure alert for post ${payload.postId}: ${describeError(error)}`,
      );
      return false;
    }
  }

  async sendTokenRefreshAlert(payload: TokenRefreshAlertPayload): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.warn(
        `Mezon is not connected; cannot send token refresh alert for ${payload.accountName} (${payload.platform})`,
      );
      return false;
    }

    const platformLabel = payload.platform.toUpperCase();
    const expiryLine = payload.tokenExpiresAt
      ? `\n⏳ Hạn token hiện tại: ${payload.tokenExpiresAt.toISOString()}`
      : '';
    const cleanError =
      payload.errorMessage.length > 240
        ? `${payload.errorMessage.slice(0, 237)}...`
        : payload.errorMessage;
    const text =
      `⚠️ Cảnh báo làm mới Token ${platformLabel} thất bại!\n` +
      `👤 Tài khoản: ${payload.accountName} (ID: ${payload.externalId})${expiryLine}\n` +
      `❌ Lý do: ${cleanError}\n` +
      `🔗 Vui lòng cập nhật lại token trong quản lý tài khoản: ${this.config.appPublicUrl}`;

    const primaryChannelId = this.config.mezon.listenChannelIds[0];
    if (primaryChannelId) {
      try {
        const channel = await this.client.channels.fetch(primaryChannelId);
        if (channel) {
          await channel.send({ t: text });
          this.logger.log(
            `Sent token refresh alert to channel ${primaryChannelId} for ${payload.accountName} (${payload.platform})`,
          );
          return true;
        }
      } catch (error) {
        this.logger.warn(
          `Channel token refresh alert failed, falling back to DM: ${describeError(error)}`,
        );
      }
    }

    const targets = (payload.targetMezonUserIds ?? []).filter(Boolean);
    let anySent = false;
    for (const userId of targets) {
      try {
        const user = await this.client.users.fetch(userId);
        if (user) {
          await user.sendDM({ t: text });
          anySent = true;
        }
      } catch (error) {
        this.logger.warn(`Failed to send token refresh DM to ${userId}: ${describeError(error)}`);
      }
    }
    return anySent;
  }
}
