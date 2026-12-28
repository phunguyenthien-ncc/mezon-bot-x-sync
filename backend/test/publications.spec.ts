import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PublicationStatus, SocialPlatform } from '@prisma/client';
import { loadAppConfig } from '../src/config/app-config';
import { PublicationsController } from '../src/publications/publications.controller';
import { PublicationsService } from '../src/publications/publications.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('Multi-platform Publications Foundation (LEAD-01 & LEAD-02)', () => {
  describe('loadAppConfig phase 2 env vars', () => {
    it('loads optional facebook and threads configs when complete', () => {
      const config = loadAppConfig({
        FB_PAGE_ID: '12345',
        FB_PAGE_ACCESS_TOKEN: 'fb-token',
        THREADS_USER_ID: '67890',
        THREADS_LONG_LIVED_TOKEN: 'th-token',
      });

      expect(config.facebook).toEqual({ pageId: '12345', pageAccessToken: 'fb-token' });
      expect(config.threads).toEqual({ userId: '67890', longLivedToken: 'th-token' });
    });

    it('throws when partial facebook or threads env vars are provided', () => {
      expect(() => loadAppConfig({ FB_PAGE_ID: '12345' })).toThrow();
      expect(() => loadAppConfig({ THREADS_USER_ID: '67890' })).toThrow();
    });
  });

  describe('PublicationsService', () => {
    it('masks accessToken in listAccounts', async () => {
      const prisma = {
        socialAccount: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'acc-1',
              platform: SocialPlatform.facebook,
              accountName: 'NCC Page',
              externalId: 'page-1',
              accessToken: 'super-secret-token',
              tokenExpiresAt: null,
              isActive: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ]),
        },
      } as unknown as PrismaService;

      const service = new PublicationsService(prisma);
      const accounts = await service.listAccounts();

      expect(accounts).toHaveLength(1);
      expect(accounts[0].hasToken).toBe(true);
      expect((accounts[0] as unknown as Record<string, unknown>).accessToken).toBeUndefined();
    });

    it('schedules a publication and resets retryCount/lastError', async () => {
      const upsert = jest.fn().mockResolvedValue({
        id: 'pub-1',
        postId: 'post-1',
        platform: SocialPlatform.threads,
        status: PublicationStatus.approved,
        retryCount: 0,
      });

      const prisma = {
        post: { findUnique: jest.fn().mockResolvedValue({ id: 'post-1' }) },
        socialAccount: { findFirst: jest.fn().mockResolvedValue({ id: 'acc-th-1' }) },
        postPublication: { upsert },
      } as unknown as PrismaService;

      const service = new PublicationsService(prisma);
      const pub = await service.schedulePublication('post-1', {
        platform: SocialPlatform.threads,
        scheduled_at: '2026-12-28T10:00:00.000Z',
      });

      expect(pub.status).toBe(PublicationStatus.approved);
      expect(upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { postId_platform: { postId: 'post-1', platform: SocialPlatform.threads } },
          create: expect.objectContaining({
            socialAccountId: 'acc-th-1',
            status: PublicationStatus.approved,
            retryCount: 0,
          }),
        }),
      );
    });

    it('rejects retrying a publication that is already published', async () => {
      const prisma = {
        postPublication: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pub-1',
            status: PublicationStatus.published,
          }),
        },
      } as unknown as PrismaService;

      const service = new PublicationsService(prisma);
      await expect(service.retryPublication('pub-1')).rejects.toThrow(BadRequestException);
      await expect(
        new PublicationsService({
          postPublication: { findUnique: jest.fn().mockResolvedValue(null) },
        } as unknown as PrismaService).retryPublication('missing'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('PublicationsController', () => {
    it('validates platform query and body schemas', async () => {
      const service = {
        listAccounts: jest.fn().mockResolvedValue([]),
        upsertAccount: jest.fn(),
        updateAccount: jest.fn(),
        listPublicationsForPost: jest.fn(),
        schedulePublication: jest.fn(),
        retryPublication: jest.fn(),
      } as unknown as PublicationsService;

      const controller = new PublicationsController(service);
      await expect(controller.listAccounts('invalid')).rejects.toThrow(BadRequestException);
      await expect(controller.upsertAccount({ platform: 'facebook' })).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('Posts multi-platform filtering (UI-02 backend)', () => {
    it('passes platform and publicationStatus filters into Prisma publications.some query', async () => {
      const { PostsService } = await import('../src/posts/posts.service');
      const findMany = jest.fn().mockResolvedValue([]);
      const count = jest.fn().mockResolvedValue(0);
      const groupBy = jest.fn().mockResolvedValue([]);

      const prisma = {
        $transaction: jest.fn().mockImplementation((ops: Promise<unknown>[]) => Promise.all(ops)),
        post: { findMany, count, groupBy },
      } as unknown as PrismaService;

      const postsService = new PostsService(prisma);
      await postsService.listPosts({
        page: 1,
        limit: 15,
        platform: SocialPlatform.facebook,
        publicationStatus: PublicationStatus.failed,
      });

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            publications: {
              some: {
                platform: SocialPlatform.facebook,
                status: PublicationStatus.failed,
              },
            },
          }),
        }),
      );
    });
  });

  describe('bulkSchedulePublications', () => {
    it('schedules selected posts sequentially across chosen time slots and rolls over days', async () => {
      const upsert = jest.fn().mockImplementation(async (args) => args.create);
      const updateMany = jest.fn().mockResolvedValue({ count: 3 });
      const prisma = {
        post: {
          findMany: jest.fn().mockResolvedValue([{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }]),
        },
        socialAccount: {
          findFirst: jest.fn().mockResolvedValue({ id: 'acc-1' }),
        },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
          cb({ postPublication: { upsert }, post: { updateMany } }),
        ),
      } as unknown as PrismaService;

      const service = new PublicationsService(prisma);
      const res = await service.bulkSchedulePublications({
        post_ids: ['p1', 'p2', 'p3'],
        platforms: [SocialPlatform.facebook, SocialPlatform.threads],
        start_date: '2026-12-30',
        time_slots: ['14:00', '09:00'],
        timezone_offset_minutes: -420,
      });

      expect(res.scheduledPostsCount).toBe(3);
      expect(res.createdOrUpdatedCount).toBe(6);
      expect(res.timeSlots).toEqual(['09:00', '14:00']);
      expect(upsert).toHaveBeenCalledTimes(6);
      // 09:00 UTC+7 -> 02:00 UTC
      expect(upsert.mock.calls[0][0].create.scheduledAt.toISOString()).toBe(
        '2026-12-30T02:00:00.000Z',
      );
      // 14:00 UTC+7 -> 07:00 UTC
      expect(upsert.mock.calls[2][0].create.scheduledAt.toISOString()).toBe(
        '2026-12-30T07:00:00.000Z',
      );
      // Rolls over to next day 09:00 UTC+7 -> 2026-12-31T02:00:00.000Z
      expect(upsert.mock.calls[4][0].create.scheduledAt.toISOString()).toBe(
        '2026-12-31T02:00:00.000Z',
      );
    });
  });
});
