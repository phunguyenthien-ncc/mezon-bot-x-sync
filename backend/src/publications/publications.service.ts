import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PostStatus, PublicationStatus, SocialAccount, SocialPlatform } from '@prisma/client';
import { decryptToken, encryptToken } from '../common/token-crypto';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import type { PostAttachment } from '../posts/posts.types';
import { PrismaService } from '../prisma/prisma.service';
import { composeSocialContentWithFooter } from '../settings/settings.service';
import { redactAccessToken } from './facebook.publisher';
import { PUBLISHER_ADAPTERS, type PublisherAdapter } from './publisher.interface';
import { ThreadsPublisher } from './threads.publisher';

export interface SafeSocialAccount {
  id: string;
  platform: SocialPlatform;
  accountName: string;
  externalId: string;
  hasToken: boolean;
  tokenExpiresAt: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertSocialAccountInput {
  platform: SocialPlatform;
  account_name: string;
  external_id: string;
  access_token: string;
  token_expires_at?: string | null;
  is_active?: boolean;
}

export interface UpdateSocialAccountInput {
  account_name?: string;
  access_token?: string;
  token_expires_at?: string | null;
  is_active?: boolean;
}

export interface SchedulePublicationInput {
  platform: SocialPlatform;
  social_account_id?: string | null;
  scheduled_at?: string | null;
  status?: PublicationStatus;
}

export interface BulkSchedulePublicationsInput {
  post_ids: string[];
  platforms: SocialPlatform[];
  start_date?: string;
  time_slots: string[];
  timezone_offset_minutes?: number;
}

@Injectable()
export class PublicationsService {
  private readonly logger = new Logger(PublicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(APP_CONFIG) private readonly config?: AppConfig,
    @Optional() @Inject(PUBLISHER_ADAPTERS) private readonly adapters: PublisherAdapter[] = [],
    @Optional() private readonly threadsPublisher?: ThreadsPublisher,
  ) {}

  toSafeAccount(account: SocialAccount): SafeSocialAccount {
    return {
      id: account.id,
      platform: account.platform,
      accountName: account.accountName,
      externalId: account.externalId,
      hasToken: Boolean(account.accessToken),
      tokenExpiresAt: account.tokenExpiresAt,
      isActive: account.isActive,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    };
  }

  async listAccounts(platform?: SocialPlatform): Promise<SafeSocialAccount[]> {
    const accounts = await this.prisma.socialAccount.findMany({
      where: platform ? { platform } : undefined,
      orderBy: [{ platform: 'asc' }, { accountName: 'asc' }],
    });
    return accounts.map((acc) => this.toSafeAccount(acc));
  }

  async upsertAccount(input: UpsertSocialAccountInput): Promise<SafeSocialAccount> {
    const tokenExpiresAt = input.token_expires_at ? new Date(input.token_expires_at) : null;
    if (tokenExpiresAt && Number.isNaN(tokenExpiresAt.getTime())) {
      throw new BadRequestException('token_expires_at không hợp lệ');
    }

    const encryptedToken = encryptToken(
      input.access_token.trim(),
      this.config?.tokenEncryptionKey,
    );

    const saved = await this.prisma.socialAccount.upsert({
      where: {
        platform_externalId: {
          platform: input.platform,
          externalId: input.external_id.trim(),
        },
      },
      create: {
        platform: input.platform,
        accountName: input.account_name.trim(),
        externalId: input.external_id.trim(),
        accessToken: encryptedToken,
        tokenExpiresAt,
        isActive: input.is_active ?? true,
      },
      update: {
        accountName: input.account_name.trim(),
        accessToken: encryptedToken,
        tokenExpiresAt,
        ...(input.is_active !== undefined ? { isActive: input.is_active } : {}),
      },
    });
    return this.toSafeAccount(saved);
  }

  async updateAccount(id: string, input: UpdateSocialAccountInput): Promise<SafeSocialAccount> {
    const existing = await this.prisma.socialAccount.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy social account ${id}`);
    }

    const tokenExpiresAt =
      input.token_expires_at === undefined
        ? undefined
        : input.token_expires_at === null
          ? null
          : new Date(input.token_expires_at);
    if (tokenExpiresAt && Number.isNaN(tokenExpiresAt.getTime())) {
      throw new BadRequestException('token_expires_at không hợp lệ');
    }

    const encryptedToken =
      input.access_token !== undefined
        ? encryptToken(input.access_token.trim(), this.config?.tokenEncryptionKey)
        : undefined;

    const updated = await this.prisma.socialAccount.update({
      where: { id },
      data: {
        ...(input.account_name !== undefined ? { accountName: input.account_name.trim() } : {}),
        ...(encryptedToken !== undefined ? { accessToken: encryptedToken } : {}),
        ...(tokenExpiresAt !== undefined ? { tokenExpiresAt } : {}),
        ...(input.is_active !== undefined ? { isActive: input.is_active } : {}),
      },
    });
    return this.toSafeAccount(updated);
  }

  async deleteAccount(id: string): Promise<{ deleted: boolean; id: string }> {
    const existing = await this.prisma.socialAccount.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy social account ${id}`);
    }
    await this.prisma.socialAccount.delete({ where: { id } });
    this.logger.log(`Deleted social account ${id} (${existing.platform})`);
    return { deleted: true, id };
  }

  async getDecryptedAccountToken(accountId: string): Promise<string> {
    const account = await this.prisma.socialAccount.findUnique({
      where: { id: accountId },
      select: { accessToken: true },
    });
    if (!account) {
      throw new NotFoundException(`Không tìm thấy social account ${accountId}`);
    }
    return decryptToken(account.accessToken, this.config?.tokenEncryptionKey);
  }

  async listPublicationsForPost(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true },
    });
    if (!post) {
      throw new NotFoundException(`Không tìm thấy bài viết ${postId}`);
    }

    return this.prisma.postPublication.findMany({
      where: { postId },
      orderBy: { platform: 'asc' },
    });
  }

  async schedulePublication(postId: string, input: SchedulePublicationInput) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true },
    });
    if (!post) {
      throw new NotFoundException(`Không tìm thấy bài viết ${postId}`);
    }

    const scheduledAt =
      input.scheduled_at === undefined
        ? new Date()
        : input.scheduled_at === null
          ? null
          : new Date(input.scheduled_at);
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
      throw new BadRequestException('scheduled_at không hợp lệ');
    }

    let socialAccountId: string | null = input.social_account_id ?? null;
    if (socialAccountId) {
      const account = await this.prisma.socialAccount.findUnique({
        where: { id: socialAccountId },
      });
      if (!account || account.platform !== input.platform) {
        throw new BadRequestException('social_account_id không khớp với nền tảng đã chọn');
      }
    } else {
      const defaultAccount = await this.prisma.socialAccount.findFirst({
        where: { platform: input.platform, isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      socialAccountId = defaultAccount?.id ?? null;
    }

    const nextStatus = input.status ?? PublicationStatus.approved;

    return this.prisma.postPublication.upsert({
      where: {
        postId_platform: {
          postId,
          platform: input.platform,
        },
      },
      create: {
        postId,
        socialAccountId,
        platform: input.platform,
        status: nextStatus,
        scheduledAt,
        retryCount: 0,
        lastError: null,
      },
      update: {
        socialAccountId,
        status: nextStatus,
        scheduledAt,
        lastError: null,
      },
    });
  }

  async retryPublication(publicationId: string) {
    const existing = await this.prisma.postPublication.findUnique({
      where: { id: publicationId },
    });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy lịch đăng ${publicationId}`);
    }
    if (existing.status === PublicationStatus.published) {
      throw new BadRequestException('Bài viết đã đăng thành công trên nền tảng này.');
    }

    return this.prisma.postPublication.update({
      where: { id: publicationId },
      data: {
        status: PublicationStatus.approved,
        retryCount: 0,
        lastError: null,
        scheduledAt: new Date(),
      },
    });
  }

  private expandBulkSlotDates(
    count: number,
    startDate: string,
    timeSlots: string[],
    timezoneOffsetMinutes = -420,
  ): { scheduledDates: Date[]; sortedSlots: string[] } {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);
    if (!match) {
      throw new BadRequestException('start_date không hợp lệ (cần YYYY-MM-DD)');
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    const sortedSlots = [...new Set(timeSlots)].sort();
    if (sortedSlots.length === 0) {
      throw new BadRequestException('Cần chọn ít nhất 1 khung giờ');
    }

    const parsedSlots = sortedSlots.map((slot) => {
      const [h, m] = slot.split(':').map(Number);
      return { h, m };
    });

    const nowMs = Date.now();
    const scheduledDates: Date[] = [];
    const maxDays = Math.ceil(count / parsedSlots.length) + 7;

    for (let dayOffset = 0; dayOffset < maxDays && scheduledDates.length < count; dayOffset += 1) {
      for (const { h, m } of parsedSlots) {
        const candidateMs =
          Date.UTC(year, month - 1, day + dayOffset, h, m, 0, 0) +
          timezoneOffsetMinutes * 60_000;
        if (candidateMs >= nowMs - 60_000) {
          scheduledDates.push(new Date(candidateMs));
          if (scheduledDates.length >= count) break;
        }
      }
    }

    if (scheduledDates.length < count) {
      throw new BadRequestException('Không thể tạo đủ khung giờ hợp lệ trong tương lai');
    }

    return { scheduledDates, sortedSlots };
  }

  async bulkSchedulePublications(input: BulkSchedulePublicationsInput) {
    const orderedUniquePostIds = [...new Set(input.post_ids)];
    const uniquePlatforms = [...new Set(input.platforms)];

    if (orderedUniquePostIds.length === 0 || uniquePlatforms.length === 0) {
      throw new BadRequestException('Cần chọn ít nhất 1 bài viết và 1 nền tảng');
    }

    const existingPosts = await this.prisma.post.findMany({
      where: { id: { in: orderedUniquePostIds } },
      select: { id: true },
    });
    const existingPostIdSet = new Set(existingPosts.map((p) => p.id));
    const validOrderedPostIds = orderedUniquePostIds.filter((id) => existingPostIdSet.has(id));

    if (validOrderedPostIds.length === 0) {
      throw new NotFoundException('Không tìm thấy bài viết hợp lệ để xếp lịch');
    }

    const tzOffset = input.timezone_offset_minutes ?? -420;
    const nowLocal = new Date(Date.now() - tzOffset * 60_000);
    const startDate = input.start_date ?? nowLocal.toISOString().slice(0, 10);
    const { scheduledDates, sortedSlots } = this.expandBulkSlotDates(
      validOrderedPostIds.length,
      startDate,
      input.time_slots,
      tzOffset,
    );

    const defaultAccountByPlatform = new Map<SocialPlatform, string | null>();
    for (const platform of uniquePlatforms) {
      const account = await this.prisma.socialAccount.findFirst({
        where: { platform, isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      defaultAccountByPlatform.set(platform, account?.id ?? null);
    }

    const results = await this.prisma.$transaction(async (tx) => {
      const upserted = [];
      for (let i = 0; i < validOrderedPostIds.length; i += 1) {
        const postId = validOrderedPostIds[i];
        const scheduledAt = scheduledDates[i];

        for (const platform of uniquePlatforms) {
          const socialAccountId = defaultAccountByPlatform.get(platform) ?? null;
          const pub = await tx.postPublication.upsert({
            where: {
              postId_platform: {
                postId,
                platform,
              },
            },
            create: {
              postId,
              socialAccountId,
              platform,
              status: PublicationStatus.approved,
              scheduledAt,
              retryCount: 0,
              lastError: null,
            },
            update: {
              socialAccountId,
              status: PublicationStatus.approved,
              scheduledAt,
              retryCount: 0,
              lastError: null,
            },
          });
          upserted.push(pub);
        }
      }
      await tx.post.updateMany({
        where: {
          id: { in: validOrderedPostIds },
          status: PostStatus.pending,
        },
        data: {
          status: PostStatus.scheduled,
        },
      });
      return upserted;
    });

    this.logger.log(
      `Bulk scheduled ${validOrderedPostIds.length} post(s) across [${uniquePlatforms.join(', ')}] using slots [${sortedSlots.join(', ')}]`,
    );

    return {
      scheduledPostsCount: validOrderedPostIds.length,
      createdOrUpdatedCount: results.length,
      scheduledTimes: scheduledDates.map((d) => d.toISOString()),
      timeSlots: sortedSlots,
    };
  }

  async publishNow(publicationId: string, options?: { async?: boolean }) {
    const existing = await this.prisma.postPublication.findUnique({
      where: { id: publicationId },
      include: {
        post: true,
        socialAccount: true,
      },
    });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy lịch đăng ${publicationId}`);
    }
    if (existing.status === PublicationStatus.published) {
      throw new BadRequestException('Bài viết đã đăng thành công trên nền tảng này.');
    }
    if (existing.status === PublicationStatus.publishing) {
      throw new BadRequestException('Bài viết đang trong quá trình đăng, vui lòng chờ.');
    }

    const adapter = this.adapters.find((item) => item.platform === existing.platform);
    if (!adapter) {
      throw new BadRequestException(
        `Chưa có publisher adapter cho nền tảng "${existing.platform}".`,
      );
    }

    const credentials = await this.resolvePublishCredentials(
      existing.platform,
      existing.socialAccount,
    );

    const lockResult = await this.prisma.postPublication.updateMany({
      where: {
        id: publicationId,
        status: { notIn: [PublicationStatus.published, PublicationStatus.publishing] },
      },
      data: {
        status: PublicationStatus.publishing,
        lastError: null,
      },
    });

    if (lockResult.count === 0) {
      throw new BadRequestException('Bài viết đang được xử lý hoặc đã đăng.');
    }

    const runPublishJob = async () => {
      try {
        const attachments = Array.isArray(existing.post.attachments)
          ? (existing.post.attachments as unknown as PostAttachment[])
          : [];
        const baseContent = existing.post.finalContent || existing.post.rawContent || '';
        const content = await composeSocialContentWithFooter(
          this.prisma,
          baseContent,
          existing.post.includeClanInvite,
        );

        const result = await adapter.publish({
          postId: existing.post.id,
          content,
          includeUrl: existing.post.includeUrl,
          customUrl: existing.post.customUrl,
          attachments,
          accessToken: credentials.accessToken,
          externalAccountId: credentials.externalAccountId,
        });

        return await this.prisma.postPublication.update({
          where: { id: publicationId },
          data: {
            status: PublicationStatus.published,
            externalPostId: result.externalPostId,
            externalUrl: result.externalUrl ?? null,
            publishedAt: new Date(),
            lastError: null,
          },
        });
      } catch (err) {
        const rawError = err instanceof Error ? err.message : 'Đăng bài thất bại';
        const safeError = redactAccessToken(rawError, credentials.accessToken);
        this.logger.warn(
          `Immediate publish failed for publication ${publicationId} (${existing.platform}): ${safeError}`,
        );

        return await this.prisma.postPublication.update({
          where: { id: publicationId },
          data: {
            status: PublicationStatus.failed,
            retryCount: { increment: 1 },
            lastError: safeError.slice(0, 1000),
          },
        });
      }
    };

    if (options?.async) {
      void runPublishJob().catch((err) => {
        this.logger.error(
          `Unhandled background publish error for ${publicationId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });

      const { post: _post, socialAccount: _acc, ...publicationRecord } = existing;
      return {
        ...publicationRecord,
        status: PublicationStatus.publishing,
        lastError: null,
      };
    }

    return runPublishJob();
  }

  async deletePublication(publicationId: string): Promise<{ deleted: boolean; id: string }> {
    const existing = await this.prisma.postPublication.findUnique({
      where: { id: publicationId },
    });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy lịch đăng ${publicationId}`);
    }
    if (existing.status === PublicationStatus.publishing) {
      throw new BadRequestException('Bài viết đang trong quá trình đăng, không thể đặt lại lúc này.');
    }

    await this.prisma.postPublication.delete({
      where: { id: publicationId },
    });

    this.logger.log(
      `Reset publication ${publicationId} (${existing.platform}) for post ${existing.postId}`,
    );
    return { deleted: true, id: publicationId };
  }

  async publishThreadsNow(postId: string, socialAccountId?: string) {
    const publisher =
      this.threadsPublisher ??
      this.adapters.find((item) => item.platform === SocialPlatform.threads);
    if (!publisher) {
      throw new ServiceUnavailableException('ThreadsPublisher chưa được khởi tạo.');
    }

    const post = await this.prisma.post.findUnique({ where: { id: postId } });
    if (!post) {
      throw new NotFoundException(`Không tìm thấy bài viết ${postId}`);
    }

    let account: SocialAccount | null = null;
    if (socialAccountId) {
      account = await this.prisma.socialAccount.findUnique({ where: { id: socialAccountId } });
      if (!account || account.platform !== SocialPlatform.threads) {
        throw new BadRequestException('social_account_id không phải tài khoản Threads hợp lệ.');
      }
      if (!account.isActive) {
        throw new BadRequestException('Tài khoản Threads đã chọn đang bị tắt.');
      }
    } else {
      account = await this.prisma.socialAccount.findFirst({
        where: { platform: SocialPlatform.threads, isActive: true },
        orderBy: { createdAt: 'asc' },
      });
    }

    const externalAccountId = account?.externalId ?? this.config?.threads?.userId ?? '';
    const accessToken = account
      ? decryptToken(account.accessToken, this.config?.tokenEncryptionKey)
      : (this.config?.threads?.longLivedToken ?? '');

    if (!externalAccountId || !accessToken) {
      throw new ServiceUnavailableException(
        'Chưa cấu hình tài khoản Threads (social_accounts hoặc THREADS_USER_ID / THREADS_LONG_LIVED_TOKEN).',
      );
    }

    const publication = await this.prisma.postPublication.upsert({
      where: {
        postId_platform: {
          postId,
          platform: SocialPlatform.threads,
        },
      },
      create: {
        postId,
        socialAccountId: account?.id ?? null,
        platform: SocialPlatform.threads,
        status: PublicationStatus.publishing,
        scheduledAt: new Date(),
        retryCount: 0,
        lastError: null,
      },
      update: {
        socialAccountId: account?.id ?? null,
        status: PublicationStatus.publishing,
        lastError: null,
      },
    });

    const attachments = Array.isArray(post.attachments)
      ? (post.attachments as unknown as PostAttachment[])
      : [];

    try {
      const baseContent = post.finalContent || post.rawContent;
      const content = await composeSocialContentWithFooter(
        this.prisma,
        baseContent,
        post.includeClanInvite,
      );
      const result = await publisher.publish({
        postId: post.id,
        content,
        includeUrl: post.includeUrl,
        customUrl: post.customUrl,
        attachments,
        accessToken,
        externalAccountId,
      });

      return await this.prisma.postPublication.update({
        where: { id: publication.id },
        data: {
          status: PublicationStatus.published,
          externalPostId: result.externalPostId,
          externalUrl: result.externalUrl ?? null,
          publishedAt: new Date(),
          lastError: null,
        },
      });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'Đăng bài lên Threads thất bại';
      const errorMessage = redactAccessToken(rawMessage, accessToken);
      await this.prisma.postPublication.update({
        where: { id: publication.id },
        data: {
          status: PublicationStatus.failed,
          retryCount: { increment: 1 },
          lastError: errorMessage,
        },
      });
      throw error;
    }
  }

  async inspectToken(input: {
    platform: SocialPlatform;
    access_token: string;
  }): Promise<{ externalId: string; accountName: string }> {
    const token = input.access_token.trim();
    if (!token) {
      throw new BadRequestException('access_token không được để trống');
    }

    if (input.platform === SocialPlatform.threads) {
      const url = `https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(token)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch((err) => {
        throw new BadRequestException(
          `Không kết nối được Threads API: ${redactAccessToken(err instanceof Error ? err.message : String(err), token)}`,
        );
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        username?: string;
        error?: { message?: string };
      };
      if (!res.ok || data.error || !data.id) {
        throw new BadRequestException(
          `Token Threads không hợp lệ: ${redactAccessToken(data.error?.message || `HTTP ${res.status}`, token)}`,
        );
      }
      return {
        externalId: data.id,
        accountName: data.username ? `@${data.username}` : data.id,
      };
    }

    if (input.platform === SocialPlatform.facebook) {
      const url = `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(token)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch((err) => {
        throw new BadRequestException(
          `Không kết nối được Facebook Graph API: ${redactAccessToken(err instanceof Error ? err.message : String(err), token)}`,
        );
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        error?: { message?: string };
      };
      if (!res.ok || data.error || !data.id) {
        throw new BadRequestException(
          `Token Facebook không hợp lệ: ${redactAccessToken(data.error?.message || `HTTP ${res.status}`, token)}`,
        );
      }
      return {
        externalId: data.id,
        accountName: data.name || data.id,
      };
    }

    throw new BadRequestException(`Nền tảng ${input.platform} chưa hỗ trợ tự lấy thông tin từ token.`);
  }

  private async resolvePublishCredentials(
    platform: SocialPlatform,
    linkedAccount: SocialAccount | null,
  ): Promise<{ externalAccountId: string; accessToken: string }> {
    let account = linkedAccount;
    if (account && !account.isActive) {
      throw new BadRequestException(
        `Tài khoản "${account.accountName}" hiện đang bị tắt. Hãy bật lại trước khi đăng.`,
      );
    }

    if (!account) {
      account = await this.prisma.socialAccount.findFirst({
        where: { platform, isActive: true },
        orderBy: { createdAt: 'asc' },
      });
    }

    if (account) {
      const accessToken = decryptToken(account.accessToken, this.config?.tokenEncryptionKey);
      return {
        externalAccountId: account.externalId,
        accessToken,
      };
    }

    if (platform === SocialPlatform.facebook && this.config?.facebook) {
      return {
        externalAccountId: this.config.facebook.pageId,
        accessToken: this.config.facebook.pageAccessToken,
      };
    }

    if (platform === SocialPlatform.threads && this.config?.threads) {
      return {
        externalAccountId: this.config.threads.userId,
        accessToken: this.config.threads.longLivedToken,
      };
    }

    throw new BadRequestException(
      `Chưa có tài khoản ${platform} nào đang hoạt động hoặc cấu hình trong .env.`,
    );
  }
}
