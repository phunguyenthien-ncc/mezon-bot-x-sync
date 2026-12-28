import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PublicationStatus, SocialAccount, SocialPlatform } from '@prisma/client';
import { decryptToken, encryptToken } from '../common/token-crypto';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import type { PostAttachment } from '../posts/posts.types';
import { PrismaService } from '../prisma/prisma.service';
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

@Injectable()
export class PublicationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(APP_CONFIG) private readonly config?: AppConfig,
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

  async publishThreadsNow(postId: string, socialAccountId?: string) {
    if (!this.threadsPublisher) {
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
      const result = await this.threadsPublisher.publish({
        postId: post.id,
        content: post.finalContent || post.rawContent,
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
      const errorMessage = error instanceof Error ? error.message : 'Đăng bài lên Threads thất bại';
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
}
