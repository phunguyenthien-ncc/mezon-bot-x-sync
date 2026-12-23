import {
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

export interface AlarmReminderPayload {
  channelId: string;
  targetMezonUserId: string;
  targetDisplayName: string;
  postId: string;
  previewText: string;
}

@Injectable()
export class MezonBotService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MezonBotService.name);
  private client: MezonClient | null = null;
  private isConnected = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly postsService: PostsService,
  ) {}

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

    client.onChannelMessage((event) => {
      void this.handleChannelMessage(event);
    });

    try {
      await client.login();
      this.isConnected = true;
      this.logger.log('Connected to Mezon Bot and listening for new channel messages');
    } catch (error) {
      this.logger.error(`Failed to connect Mezon Bot: ${describeError(error)}`);
    }
  }

  async handleChannelMessage(event: ChannelMessage): Promise<void> {
    if (event.sender_id === this.config.mezon.botId) return;

    const allowlist = this.config.mezon.listenChannelIds;
    if (allowlist.length > 0 && !allowlist.includes(event.channel_id)) return;

    const rawText = typeof event.content?.t === 'string' ? event.content.t.trim() : '';
    const extracted = this.extractCommandContent(rawText);
    if (extracted === null) return;

    const ref = event.references?.[0];
    if (ref?.message_ref_id) {
      await this.handleReplyPostCommand(event, ref, extracted);
      return;
    }

    const rawContent = extracted;
    const attachments = this.extractAttachments(event.attachments);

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

  private async handleReplyPostCommand(
    event: ChannelMessage,
    ref: NonNullable<ChannelMessage['references']>[number],
    commandRestText: string,
  ): Promise<void> {
    const targetChannelId = ref.channel_id || event.channel_id;
    let cachedOriginal: {
      content?: { t?: unknown };
      attachments?: ChannelMessage['attachments'];
    } | null = null;

    if (this.client && this.isConnected) {
      try {
        const channel = await this.client.channels.fetch(targetChannelId);
        cachedOriginal = (await channel.messages.fetch(ref.message_ref_id)) ?? null;
      } catch {
        // Message may predate bot startup or not be in local SQLite cache; fall back to ref.content
      }
    }

    const refText = this.extractReferencedText(cachedOriginal?.content?.t ?? ref.content);
    const rawContent = refText || commandRestText;
    const cachedAttachments = this.extractAttachments(cachedOriginal?.attachments);
    const attachments =
      cachedAttachments.length > 0 ? cachedAttachments : this.extractAttachments(event.attachments);

    if (!rawContent && attachments.length === 0) return;

    const authorMezonId = ref.message_sender_id || event.sender_id;
    const authorName =
      ref.message_sender_clan_nick ||
      ref.message_sender_display_name ||
      ref.message_sender_username ||
      authorMezonId;

    try {
      const result = await this.postsService.ingestFromMezon({
        mezonMessageId: ref.message_ref_id,
        mezonChannelId: targetChannelId,
        authorMezonId,
        authorName,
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
        `Failed to save replied Mezon message ${ref.message_ref_id}: ${describeError(error)}`,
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
      await channel.sendEphemeral(event.sender_id, { t: message }, event.message_id || event.id);
    } catch (error) {
      this.logger.warn(`Failed to send ephemeral feedback: ${describeError(error)}`);
    }
  }

  private extractAttachments(rawAttachments: ChannelMessage['attachments']): PostAttachment[] {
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
}
