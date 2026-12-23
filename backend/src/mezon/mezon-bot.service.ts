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

    const rawContent = typeof event.content?.t === 'string' ? event.content.t.trim() : '';
    const attachments: PostAttachment[] = (event.attachments ?? [])
      .filter(
        (att): att is typeof att & { url: string } =>
          typeof att?.url === 'string' && att.url.trim().length > 0,
      )
      .map((att) => ({
        url: att.url.trim(),
        mime_type: att.filetype?.trim() || 'application/octet-stream',
        filename: att.filename?.trim() || 'attachment',
      }));

    // Ignore empty messages (no text and no attachments)
    if (!rawContent && attachments.length === 0) return;

    const mezonMessageId = event.message_id || event.id;
    if (!mezonMessageId) return;

    const authorName = event.clan_nick || event.display_name || event.username || event.sender_id;

    try {
      await this.postsService.ingestFromMezon({
        mezonMessageId,
        mezonChannelId: event.channel_id,
        authorMezonId: event.sender_id,
        authorName,
        rawContent,
        attachments,
      });
    } catch (error) {
      this.logger.error(`Failed to save Mezon message ${mezonMessageId}: ${describeError(error)}`);
    }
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
