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
      this.logger.warn('Chưa cấu hình MEZON_BOT_ID / MEZON_TOKEN; bỏ qua kết nối Mezon WebSocket.');
      return;
    }
    void this.connect();
  }

  onModuleDestroy(): void {
    try {
      this.client?.closeSocket();
      this.isConnected = false;
      this.logger.log('Đã ngắt kết nối Mezon');
    } catch (error) {
      this.logger.warn(`Đóng kết nối Mezon chưa trọn vẹn: ${describeError(error)}`);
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
      this.logger.log('Đã kết nối Mezon Bot và bắt đầu lắng nghe tin nhắn mới');
    } catch (error) {
      this.logger.error(`Không thể kết nối Mezon Bot: ${describeError(error)}`);
    }
  }

  async handleChannelMessage(event: ChannelMessage): Promise<void> {
    if (event.sender_id === this.config.mezon.botId) return;

    const allowlist = this.config.mezon.listenChannelIds;
    if (allowlist.length > 0 && !allowlist.includes(event.channel_id)) return;

    const rawContent = typeof event.content?.t === 'string' ? event.content.t.trim() : '';
    const attachments: PostAttachment[] = (event.attachments ?? [])
      .filter((att): att is typeof att & { url: string } => Boolean(att.url))
      .map((att) => ({
        url: att.url,
        mime_type: att.filetype ?? 'application/octet-stream',
        filename: att.filename ?? 'attachment',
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
      this.logger.error(`Lỗi lưu tin nhắn Mezon ${mezonMessageId}: ${describeError(error)}`);
    }
  }

  async sendAlarmReminder(payload: AlarmReminderPayload): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.warn(`Mezon chưa kết nối, không thể gửi nhắc lịch cho bài ${payload.postId}`);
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
        `Đã gửi nhắc lịch Mezon tới ${payload.targetMezonUserId} cho bài ${payload.postId}`,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Gửi nhắc lịch Mezon thất bại (post=${payload.postId}): ${describeError(error)}`,
      );
      return false;
    }
  }
}
