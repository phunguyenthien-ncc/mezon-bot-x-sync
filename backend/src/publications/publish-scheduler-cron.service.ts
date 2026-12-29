import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  Post,
  PostPublication,
  PublicationStatus,
  SocialAccount,
  SocialPlatform,
} from '@prisma/client';
import { describeError } from '../common/errors';
import { decryptToken } from '../common/token-crypto';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { MezonBotService } from '../mezon/mezon-bot.service';
import type { PostAttachment } from '../posts/posts.types';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEFAULT_CLAN_INVITE_PREFIX,
  DEFAULT_CLAN_INVITE_URL,
  DEFAULT_SETTING_ID,
} from '../settings/settings.service';
import { PUBLISHER_ADAPTERS, type PublisherAdapter } from './publisher.interface';
import {
  appendClanInviteToContent,
  redactAccessToken,
  ThreadsPublishError,
} from './threads.publisher';

export const MAX_PUBLISH_RETRIES = 3;
export const BASE_RETRY_DELAY_MS = 2 * 60_000; // 2m -> 4m -> 8m
const BATCH_LIMIT = 20;

export type PublicationWithRelations = PostPublication & {
  post: Post;
  socialAccount: SocialAccount | null;
};

export interface ProcessDueSummary {
  claimed: number;
  published: number;
  retrying: number;
  failed: number;
  skipped: number;
}

export function computeBackoffDelayMs(nextRetryCount: number): number {
  const exponent = Math.max(0, nextRetryCount - 1);
  return BASE_RETRY_DELAY_MS * Math.pow(2, exponent);
}

export function isRetryablePublishError(error: unknown): boolean {
  if (error instanceof ThreadsPublishError) {
    return error.options.retryable;
  }

  if (error && typeof error === 'object') {
    const maybeRetryable = (error as { retryable?: unknown; options?: { retryable?: unknown } })
      .retryable ?? (error as { options?: { retryable?: unknown } }).options?.retryable;
    if (typeof maybeRetryable === 'boolean') {
      return maybeRetryable;
    }

    const status = (error as { status?: unknown; statusCode?: unknown }).status ??
      (error as { statusCode?: unknown }).statusCode;
    if (typeof status === 'number') {
      return status >= 500 || status === 429;
    }
  }

  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('network') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('429')
  ) {
    return true;
  }

  return false;
}

@Injectable()
export class PublishSchedulerCronService {
  private readonly logger = new Logger(PublishSchedulerCronService.name);
  private readonly adapterMap: Map<SocialPlatform, PublisherAdapter>;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(PUBLISHER_ADAPTERS) adapters: PublisherAdapter[] = [],
    @Optional() @Inject(APP_CONFIG) private readonly config?: AppConfig,
    @Optional() private readonly mezonBot?: MezonBotService,
  ) {
    this.adapterMap = new Map(adapters.map((adapter) => [adapter.platform, adapter]));
  }

  @Cron('* * * * *')
  async handleCron(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.processDuePublications(new Date());
    } catch (error) {
      this.logger.error(`PublishSchedulerCron execution failed: ${describeError(error)}`);
    } finally {
      this.running = false;
    }
  }

  async processDuePublications(now: Date = new Date()): Promise<ProcessDueSummary> {
    const summary: ProcessDueSummary = {
      claimed: 0,
      published: 0,
      retrying: 0,
      failed: 0,
      skipped: 0,
    };

    const dueItems = await this.prisma.postPublication.findMany({
      where: {
        status: PublicationStatus.approved,
        scheduledAt: { lte: now },
        platform: {
          in: [SocialPlatform.facebook, SocialPlatform.threads],
        },
      },
      orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
      take: BATCH_LIMIT,
      include: {
        post: true,
        socialAccount: true,
      },
    });

    for (const item of dueItems) {
      try {
        const outcome = await this.processSinglePublication(item, now);
        if (outcome === 'skipped') {
          summary.skipped += 1;
        } else {
          summary.claimed += 1;
          summary[outcome] += 1;
        }
      } catch (unexpected) {
        // Isolate unexpected per-item failures so other platforms/posts continue unaffected
        this.logger.error(
          `Unexpected error processing publication ${item.id} (${item.platform}): ${describeError(unexpected)}`,
        );
        summary.failed += 1;
      }
    }

    return summary;
  }

  private async processSinglePublication(
    item: PublicationWithRelations,
    now: Date,
  ): Promise<'published' | 'retrying' | 'failed' | 'skipped'> {
    // Atomic lock: only the worker that transitions APPROVED -> PUBLISHING proceeds
    const lock = await this.prisma.postPublication.updateMany({
      where: {
        id: item.id,
        status: PublicationStatus.approved,
      },
      data: {
        status: PublicationStatus.publishing,
        lastError: null,
      },
    });

    if (lock.count === 0) {
      return 'skipped';
    }

    let resolvedToken = '';
    try {
      const adapter = this.adapterMap.get(item.platform);
      if (!adapter) {
        throw new ThreadsPublishError(
          `Chưa có PublisherAdapter được đăng ký cho nền tảng ${item.platform}.`,
          { retryable: false },
        );
      }

      const credentials = await this.resolveCredentials(item);
      resolvedToken = credentials.accessToken;

      const attachments = Array.isArray(item.post.attachments)
        ? (item.post.attachments as unknown as PostAttachment[])
        : [];

      let content = item.post.finalContent || item.post.rawContent;
      if (item.post.includeClanInvite && this.prisma.appSetting) {
        const setting = await this.prisma.appSetting
          .findUnique({
            where: { id: DEFAULT_SETTING_ID },
            select: { clanInviteUrl: true, clanInvitePrefix: true },
          })
          .catch(() => null);
        const clanInviteUrl = setting ? setting.clanInviteUrl : DEFAULT_CLAN_INVITE_URL;
        const clanInvitePrefix = setting ? setting.clanInvitePrefix : DEFAULT_CLAN_INVITE_PREFIX;
        content = appendClanInviteToContent(content, clanInviteUrl, clanInvitePrefix);
      }

      const result = await adapter.publish({
        postId: item.postId,
        content,
        includeUrl: item.post.includeUrl,
        customUrl: item.post.customUrl,
        attachments,
        accessToken: credentials.accessToken,
        externalAccountId: credentials.externalAccountId,
      });

      await this.prisma.postPublication.update({
        where: { id: item.id },
        data: {
          status: PublicationStatus.published,
          externalPostId: result.externalPostId,
          externalUrl: result.externalUrl ?? null,
          publishedAt: now,
          lastError: null,
        },
      });

      this.logger.log(
        `Auto-published post ${item.postId} to ${item.platform} -> ${result.externalPostId}`,
      );
      return 'published';
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : describeError(error);
      const safeErrorMessage = redactAccessToken(rawMessage, resolvedToken);
      const retryable = isRetryablePublishError(error);
      const nextRetryCount = item.retryCount + 1;

      if (retryable && nextRetryCount < MAX_PUBLISH_RETRIES) {
        const delayMs = computeBackoffDelayMs(nextRetryCount);
        const nextScheduledAt = new Date(now.getTime() + delayMs);

        await this.prisma.postPublication.update({
          where: { id: item.id },
          data: {
            status: PublicationStatus.approved,
            retryCount: nextRetryCount,
            scheduledAt: nextScheduledAt,
            lastError: safeErrorMessage,
          },
        });

        this.logger.warn(
          `Publish ${item.id} (${item.platform}) failed (attempt ${nextRetryCount}/${MAX_PUBLISH_RETRIES}); scheduled retry at ${nextScheduledAt.toISOString()}: ${safeErrorMessage}`,
        );
        return 'retrying';
      }

      await this.prisma.postPublication.update({
        where: { id: item.id },
        data: {
          status: PublicationStatus.failed,
          retryCount: nextRetryCount,
          lastError: safeErrorMessage,
        },
      });

      this.logger.error(
        `Publish ${item.id} (${item.platform}) permanently FAILED after ${nextRetryCount} attempt(s): ${safeErrorMessage}`,
      );

      if (this.mezonBot) {
        await this.mezonBot.sendPublishFailureAlert({
          channelId: item.post.mezonChannelId,
          authorMezonId: item.post.authorMezonId,
          authorName: item.post.authorName,
          postId: item.postId,
          platform: item.platform,
          retryCount: nextRetryCount,
          errorMessage: safeErrorMessage,
        });
      }

      return 'failed';
    }
  }

  private async resolveCredentials(
    item: PublicationWithRelations,
  ): Promise<{ externalAccountId: string; accessToken: string }> {
    let account = item.socialAccount;

    if (account && !account.isActive) {
      throw new ThreadsPublishError(
        `Tài khoản ${account.accountName} (${item.platform}) đang bị tắt.`,
        { retryable: false },
      );
    }

    if (!account) {
      account = await this.prisma.socialAccount.findFirst({
        where: { platform: item.platform, isActive: true },
        orderBy: { createdAt: 'asc' },
      });
    }

    if (account) {
      return {
        externalAccountId: account.externalId,
        accessToken: decryptToken(account.accessToken, this.config?.tokenEncryptionKey),
      };
    }

    if (item.platform === SocialPlatform.threads && this.config?.threads) {
      return {
        externalAccountId: this.config.threads.userId,
        accessToken: this.config.threads.longLivedToken,
      };
    }

    if (item.platform === SocialPlatform.facebook && this.config?.facebook) {
      return {
        externalAccountId: this.config.facebook.pageId,
        accessToken: this.config.facebook.pageAccessToken,
      };
    }

    throw new ThreadsPublishError(
      `Chưa cấu hình tài khoản hoặc token cho nền tảng ${item.platform}.`,
      { retryable: false },
    );
  }
}
