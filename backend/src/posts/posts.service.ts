import { forwardRef, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Post, PostStatus, Prisma, PublicationStatus, SocialPlatform } from '@prisma/client';
import { computeContentHash, normalizeForHash } from '../common/text-hash';
import {
  appendCdnSignature,
  extractChannelIdFromMezonCdnUrl,
  isMezonCdnHost,
} from '../mezon/attachment-url';
import { MezonBotService } from '../mezon/mezon-bot.service';
import { PrismaService } from '../prisma/prisma.service';
import type { IngestMezonMessageInput } from './posts.types';

export type PostSortOption =
  | 'priority'
  | 'priority_oldest'
  | 'newest'
  | 'oldest'
  | 'author_asc'
  | 'author_desc';

export type PostPlatformFilter = 'x' | SocialPlatform;

export interface ListPostsQuery {
  page: number;
  limit: number;
  status?: PostStatus;
  isDuplicate?: boolean;
  search?: string;
  sort?: PostSortOption;
  platform?: PostPlatformFilter;
  publicationStatus?: PublicationStatus;
}

export interface PostStatusCounts {
  all: number;
  pending: number;
  scheduled: number;
  posted: number;
  ignored: number;
}

export interface UpdatePostInput {
  final_content?: string;
  include_url?: boolean;
  custom_url?: string | null;
  include_clan_invite?: boolean;
  status?: PostStatus;
}

export interface BulkDeleteQueuePostsInput {
  ids?: string[];
  all?: boolean;
  status?: PostStatus;
}

const QUEUE_STATUSES: PostStatus[] = [PostStatus.pending, PostStatus.scheduled];

@Injectable()
export class PostsService {
  private readonly logger = new Logger(PostsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(forwardRef(() => MezonBotService))
    private readonly mezonBotService?: MezonBotService,
  ) {}

  private isSignableMezonUrl(rawUrl: string): boolean {
    try {
      return isMezonCdnHost(new URL(rawUrl).hostname);
    } catch {
      return false;
    }
  }

  private async refreshPostsAttachments<
    T extends { attachments: Prisma.JsonValue; mezonChannelId?: string | null },
  >(posts: T[]): Promise<T[]> {
    if (!this.mezonBotService || posts.length === 0) {
      return posts;
    }

    const channelIds = new Set<string>();
    for (const post of posts) {
      if (!Array.isArray(post.attachments)) continue;
      for (const entry of post.attachments) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const rawUrl = (entry as Record<string, unknown>).url;
        if (typeof rawUrl !== 'string' || !this.isSignableMezonUrl(rawUrl)) continue;
        const channelId =
          extractChannelIdFromMezonCdnUrl(rawUrl) || post.mezonChannelId?.trim() || '';
        if (channelId) channelIds.add(channelId);
      }
    }

    if (channelIds.size === 0) {
      return posts;
    }

    const signatureMap = new Map<string, string>();
    await Promise.all(
      Array.from(channelIds).map(async (channelId) => {
        try {
          const sig = await this.mezonBotService!.getCdnSignature(channelId);
          if (sig) signatureMap.set(channelId, sig);
        } catch {
          // Keep existing URL if signature generation is temporarily unavailable
        }
      }),
    );

    if (signatureMap.size === 0) {
      return posts;
    }

    return posts.map((post) => {
      if (!Array.isArray(post.attachments) || post.attachments.length === 0) {
        return post;
      }

      let changed = false;
      const signedAttachments = post.attachments.map((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
        const record = entry as Record<string, unknown>;
        const rawUrl = record.url;
        if (typeof rawUrl !== 'string' || !this.isSignableMezonUrl(rawUrl)) return entry;

        const channelId =
          extractChannelIdFromMezonCdnUrl(rawUrl) || post.mezonChannelId?.trim() || '';
        const freshSig = channelId ? signatureMap.get(channelId) : undefined;
        if (!freshSig) return entry;

        const nextUrl = appendCdnSignature(rawUrl, freshSig);
        if (nextUrl === rawUrl) return entry;
        changed = true;
        return { ...record, url: nextUrl };
      });

      return changed
        ? { ...post, attachments: signedAttachments as Prisma.JsonValue }
        : post;
    });
  }

  async syncAuthorAvatar(authorMezonId: string, avatarUrl: string): Promise<void> {
    const trimmedId = authorMezonId.trim();
    const trimmedUrl = avatarUrl.trim();
    if (!trimmedId || !trimmedUrl) return;

    await Promise.all([
      this.prisma.mezonContact
        .updateMany({
          where: { mezonUserId: trimmedId },
          data: { avatarUrl: trimmedUrl },
        })
        .catch(() => undefined),
      this.prisma.post
        .updateMany({
          where: { authorMezonId: trimmedId, authorAvatarUrl: null },
          data: { authorAvatarUrl: trimmedUrl },
        })
        .catch(() => undefined),
    ]);
  }

  async ingestFromMezon(input: IngestMezonMessageInput): Promise<{ post: Post; created: boolean }> {
    const existingById = await this.prisma.post.findUnique({
      where: { mezonMessageId: input.mezonMessageId },
    });
    if (existingById) {
      return { post: existingById, created: false };
    }

    const normalized = normalizeForHash(input.rawContent);
    const contentHash = computeContentHash(input.rawContent);

    let duplicateOfId: string | null = null;
    if (normalized.length > 0) {
      const earlier = await this.prisma.post.findFirst({
        where: { contentHash },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      duplicateOfId = earlier?.id ?? null;
    }

    try {
      const post = await this.prisma.post.create({
        data: {
          mezonMessageId: input.mezonMessageId,
          mezonChannelId: input.mezonChannelId,
          authorMezonId: input.authorMezonId,
          authorName: input.authorName,
          authorAvatarUrl: input.authorAvatarUrl ?? null,
          rawContent: input.rawContent,
          finalContent: input.rawContent,
          contentHash,
          isDuplicate: duplicateOfId !== null,
          duplicateOfId,
          attachments: input.attachments as unknown as Prisma.InputJsonValue,
          status: PostStatus.pending,
        },
      });
      this.logger.log(
        `Saved post ${post.id} (mezon_message_id=${post.mezonMessageId}, duplicate=${post.isDuplicate})`,
      );
      return { post, created: true };
    } catch (error) {
      // Handle race condition on concurrent duplicate Mezon event (DD-01)
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.prisma.post.findUniqueOrThrow({
          where: { mezonMessageId: input.mezonMessageId },
        });
        return { post: existing, created: false };
      }
      throw error;
    }
  }

  private resolveOrderBy(
    sort: PostSortOption = 'priority',
  ): Prisma.PostOrderByWithRelationInput | Prisma.PostOrderByWithRelationInput[] {
    switch (sort) {
      case 'priority_oldest':
        return [{ status: 'asc' }, { createdAt: 'asc' }];
      case 'newest':
        return { createdAt: 'desc' };
      case 'oldest':
        return { createdAt: 'asc' };
      case 'author_asc':
        return [{ authorName: 'asc' }, { createdAt: 'desc' }];
      case 'author_desc':
        return [{ authorName: 'desc' }, { createdAt: 'desc' }];
      case 'priority':
      default:
        return [
          { status: 'asc' },
          { postedAt: { sort: 'desc', nulls: 'last' } },
          { createdAt: 'desc' },
        ];
    }
  }

  async listPosts(query: ListPostsQuery) {
    const baseWhere: Prisma.PostWhereInput = {};
    if (typeof query.isDuplicate === 'boolean') {
      baseWhere.isDuplicate = query.isDuplicate;
    }
    if (query.search) {
      baseWhere.OR = [
        { rawContent: { contains: query.search, mode: 'insensitive' } },
        { finalContent: { contains: query.search, mode: 'insensitive' } },
        { authorName: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    if (query.platform === SocialPlatform.facebook || query.platform === SocialPlatform.threads) {
      baseWhere.publications = {
        some: {
          platform: query.platform,
          ...(query.publicationStatus ? { status: query.publicationStatus } : {}),
        },
      };
    } else if (query.publicationStatus) {
      baseWhere.publications = {
        some: {
          status: query.publicationStatus,
        },
      };
    }

    const postedCondition: Prisma.PostWhereInput =
      query.platform === 'x'
        ? { status: PostStatus.posted }
        : query.platform === SocialPlatform.facebook || query.platform === SocialPlatform.threads
          ? {
              publications: {
                some: {
                  platform: query.platform,
                  status: PublicationStatus.published,
                },
              },
            }
          : {
              OR: [
                { status: PostStatus.posted },
                { publications: { some: { status: PublicationStatus.published } } },
              ],
            };

    const where: Prisma.PostWhereInput =
      query.status === PostStatus.posted
        ? { AND: [baseWhere, postedCondition] }
        : query.status
          ? { ...baseWhere, status: query.status }
          : { ...baseWhere };

    const skip = (query.page - 1) * query.limit;
    const orderBy = this.resolveOrderBy(query.sort);
    const [items, total, groupedCounts, multiPlatformPostedCount] = await this.prisma.$transaction([
      this.prisma.post.findMany({
        where,
        orderBy,
        skip,
        take: query.limit,
        include: {
          alarm: true,
          publications: true,
          duplicateOf: {
            select: { id: true, authorName: true, createdAt: true },
          },
        },
      }),
      this.prisma.post.count({ where }),
      this.prisma.post.groupBy({
        by: ['status'],
        where: baseWhere,
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
      this.prisma.post.count({
        where: { AND: [baseWhere, postedCondition] },
      }),
    ]);

    const statusCounts: PostStatusCounts = {
      all: 0,
      pending: 0,
      scheduled: 0,
      posted: 0,
      ignored: 0,
    };
    for (const row of groupedCounts) {
      const count = typeof row._count === 'object' && row._count ? (row._count._all ?? 0) : 0;
      statusCounts[row.status] = count;
      statusCounts.all += count;
    }
    statusCounts.posted = multiPlatformPostedCount;

    const signedItems = await this.refreshPostsAttachments(items);

    return {
      items: signedItems,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
      statusCounts,
    };
  }

  async getPostById(id: string) {
    const post = await this.prisma.post.findUnique({
      where: { id },
      include: {
        alarm: true,
        publications: true,
        duplicateOf: {
          select: { id: true, authorName: true, rawContent: true, createdAt: true },
        },
      },
    });
    if (!post) {
      throw new NotFoundException(`Không tìm thấy bài viết ${id}`);
    }
    const [signed] = await this.refreshPostsAttachments([post]);
    return signed;
  }

  async updatePost(id: string, input: UpdatePostInput) {
    await this.getPostById(id);

    const data: Prisma.PostUpdateInput = {};
    if (input.final_content !== undefined) {
      data.finalContent = input.final_content;
    }
    if (input.include_url !== undefined) {
      data.includeUrl = input.include_url;
    }
    if (input.custom_url !== undefined) {
      data.customUrl = input.custom_url;
    }
    if (input.include_clan_invite !== undefined) {
      data.includeClanInvite = input.include_clan_invite;
    }
    if (input.status !== undefined) {
      data.status = input.status;
      if (input.status === PostStatus.posted) {
        data.postedAt = new Date();
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.post.update({
        where: { id },
        data,
        include: {
          alarm: true,
          publications: true,
          duplicateOf: {
            select: { id: true, authorName: true, rawContent: true, createdAt: true },
          },
        },
      });

      // When marked as posted or ignored, automatically turn off active alarm
      if (
        (input.status === PostStatus.posted || input.status === PostStatus.ignored) &&
        updated.alarm?.isEnabled
      ) {
        await tx.postAlarm.update({
          where: { postId: id },
          data: { isEnabled: false },
        });
        updated.alarm.isEnabled = false;
      }

      return updated;
    });

    const [signed] = await this.refreshPostsAttachments([result]);
    return signed;
  }

  async bulkDeleteQueuePosts(input: BulkDeleteQueuePostsInput): Promise<{ deletedCount: number }> {
    const allowedStatuses =
      input.status && QUEUE_STATUSES.includes(input.status) ? [input.status] : QUEUE_STATUSES;

    const where: Prisma.PostWhereInput = {
      status: { in: allowedStatuses },
    };

    if (!input.all) {
      const ids = input.ids ?? [];
      if (ids.length === 0) {
        return { deletedCount: 0 };
      }
      where.id = { in: ids };
    }

    const result = await this.prisma.post.deleteMany({ where });
    this.logger.log(`Bulk deleted ${result.count} queued post(s)`);
    return { deletedCount: result.count };
  }

  async deletePost(id: string): Promise<{ deleted: boolean; id: string }> {
    await this.getPostById(id);
    await this.prisma.post.delete({ where: { id } });
    this.logger.log(`Deleted post ${id}`);
    return { deleted: true, id };
  }
}
