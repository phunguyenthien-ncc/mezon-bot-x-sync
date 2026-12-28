import { PublicationStatus, SocialPlatform } from '@prisma/client';
import type { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import {
  BASE_RETRY_DELAY_MS,
  computeBackoffDelayMs,
  MAX_PUBLISH_RETRIES,
  PublishSchedulerCronService,
} from '../src/publications/publish-scheduler-cron.service';
import type { PublisherAdapter } from '../src/publications/publisher.interface';
import { ThreadsPublishError } from '../src/publications/threads.publisher';

function makePublication(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'pub-1',
    postId: 'post-1',
    socialAccountId: 'acc-1',
    platform: SocialPlatform.threads,
    status: PublicationStatus.approved,
    scheduledAt: new Date('2026-12-28T07:00:00.000Z'),
    retryCount: 0,
    lastError: null,
    externalPostId: null,
    externalUrl: null,
    publishedAt: null,
    createdAt: new Date('2026-12-28T06:00:00.000Z'),
    updatedAt: new Date('2026-12-28T06:00:00.000Z'),
    post: {
      id: 'post-1',
      mezonMessageId: 'msg-1',
      mezonChannelId: '2089359329672040448',
      authorMezonId: '2047322001495822336',
      authorName: 'luc.huynhtan',
      authorAvatarUrl: null,
      rawContent: 'Bài viết test cron',
      finalContent: 'Bài viết test cron',
      contentHash: 'hash',
      isDuplicate: false,
      duplicateOfId: null,
      includeUrl: false,
      customUrl: null,
      attachments: [],
      status: 'pending',
      createdAt: new Date('2026-12-28T06:00:00.000Z'),
      postedAt: null,
    },
    socialAccount: {
      id: 'acc-1',
      platform: SocialPlatform.threads,
      accountName: '@luc.jd04',
      externalId: '30064053869897733',
      accessToken: 'plain-secret-token',
      tokenExpiresAt: null,
      isActive: true,
      createdAt: new Date('2026-12-28T05:00:00.000Z'),
      updatedAt: new Date('2026-12-28T05:00:00.000Z'),
    },
    ...overrides,
  };
}

describe('PublishSchedulerCronService (CRON-01)', () => {
  const now = new Date('2026-12-28T07:05:00.000Z');

  it('prevents duplicate publishing via atomic APPROVED -> PUBLISHING lock', async () => {
    const publishMock = jest.fn();
    const threadsAdapter: PublisherAdapter = {
      platform: SocialPlatform.threads,
      publish: publishMock,
    };

    const prisma = {
      postPublication: {
        findMany: jest.fn().mockResolvedValue([makePublication()]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }), // Already claimed by another worker
        update: jest.fn(),
      },
      socialAccount: { findFirst: jest.fn() },
    } as unknown as PrismaService;

    const cron = new PublishSchedulerCronService(prisma, [threadsAdapter]);
    const summary = await cron.processDuePublications(now);

    expect(summary).toEqual({ claimed: 0, published: 0, retrying: 0, failed: 0, skipped: 1 });
    expect(publishMock).not.toHaveBeenCalled();
    expect(prisma.postPublication.update).not.toHaveBeenCalled();
  });

  it('isolates platform errors: Facebook 500 failure does NOT block Threads from publishing', async () => {
    const fbPub = makePublication({
      id: 'pub-fb',
      platform: SocialPlatform.facebook,
      socialAccount: {
        id: 'acc-fb',
        platform: SocialPlatform.facebook,
        accountName: 'NCC Page',
        externalId: 'fb-page-1',
        accessToken: 'fb-token',
        tokenExpiresAt: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    });
    const threadsPub = makePublication({
      id: 'pub-th',
      platform: SocialPlatform.threads,
    });

    const fbAdapter: PublisherAdapter = {
      platform: SocialPlatform.facebook,
      publish: jest.fn().mockRejectedValue(new Error('HTTP 500 Facebook internal error')),
    };
    const threadsAdapter: PublisherAdapter = {
      platform: SocialPlatform.threads,
      publish: jest.fn().mockResolvedValue({
        externalPostId: 'th-999',
        externalUrl: 'https://www.threads.net/@luc.jd04/post/999',
      }),
    };

    const prisma = {
      postPublication: {
        findMany: jest.fn().mockResolvedValue([fbPub, threadsPub]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      socialAccount: { findFirst: jest.fn() },
    } as unknown as PrismaService;

    const mezonBot = {
      sendPublishFailureAlert: jest.fn().mockResolvedValue(true),
    } as unknown as MezonBotService;

    const cron = new PublishSchedulerCronService(
      prisma,
      [fbAdapter, threadsAdapter],
      undefined,
      mezonBot,
    );
    const summary = await cron.processDuePublications(now);

    expect(summary).toEqual({ claimed: 2, published: 1, retrying: 1, failed: 0, skipped: 0 });
    expect(threadsAdapter.publish).toHaveBeenCalledTimes(1);
    expect(prisma.postPublication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pub-th' },
        data: expect.objectContaining({
          status: PublicationStatus.published,
          externalPostId: 'th-999',
        }),
      }),
    );
    // Facebook scheduled for retry #1 (+2 min), no permanent alert yet
    expect(prisma.postPublication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pub-fb' },
        data: expect.objectContaining({
          status: PublicationStatus.approved,
          retryCount: 1,
          scheduledAt: new Date(now.getTime() + BASE_RETRY_DELAY_MS),
        }),
      }),
    );
    expect(mezonBot.sendPublishFailureAlert).not.toHaveBeenCalled();
  });

  it('retries with exponential backoff up to 3 attempts, then marks FAILED and alerts Mezon', async () => {
    expect(computeBackoffDelayMs(1)).toBe(2 * 60_000);
    expect(computeBackoffDelayMs(2)).toBe(4 * 60_000);
    expect(computeBackoffDelayMs(3)).toBe(8 * 60_000);

    const threadsAdapter: PublisherAdapter = {
      platform: SocialPlatform.threads,
      publish: jest
        .fn()
        .mockRejectedValue(new ThreadsPublishError('Threads 503 unavailable', { retryable: true })),
    };

    const mezonBot = {
      sendPublishFailureAlert: jest.fn().mockResolvedValue(true),
    } as unknown as MezonBotService;

    // Attempt 2 (retryCount = 1 -> 2, backoff 4 min)
    const prismaAttempt2 = {
      postPublication: {
        findMany: jest.fn().mockResolvedValue([makePublication({ retryCount: 1 })]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      socialAccount: { findFirst: jest.fn() },
    } as unknown as PrismaService;

    const cron2 = new PublishSchedulerCronService(prismaAttempt2, [threadsAdapter], undefined, mezonBot);
    const res2 = await cron2.processDuePublications(now);
    expect(res2.retrying).toBe(1);
    expect(prismaAttempt2.postPublication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pub-1' },
        data: expect.objectContaining({
          status: PublicationStatus.approved,
          retryCount: 2,
          scheduledAt: new Date(now.getTime() + 4 * 60_000),
        }),
      }),
    );
    expect(mezonBot.sendPublishFailureAlert).not.toHaveBeenCalled();

    // Attempt 3 (retryCount = 2 -> 3 = MAX_PUBLISH_RETRIES -> FAILED + Mezon alert)
    const prismaAttempt3 = {
      postPublication: {
        findMany: jest.fn().mockResolvedValue([makePublication({ retryCount: MAX_PUBLISH_RETRIES - 1 })]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      socialAccount: { findFirst: jest.fn() },
    } as unknown as PrismaService;

    const cron3 = new PublishSchedulerCronService(prismaAttempt3, [threadsAdapter], undefined, mezonBot);
    const res3 = await cron3.processDuePublications(now);
    expect(res3.failed).toBe(1);
    expect(prismaAttempt3.postPublication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pub-1' },
        data: expect.objectContaining({
          status: PublicationStatus.failed,
          retryCount: MAX_PUBLISH_RETRIES,
        }),
      }),
    );
    expect(mezonBot.sendPublishFailureAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        postId: 'post-1',
        platform: SocialPlatform.threads,
        retryCount: MAX_PUBLISH_RETRIES,
      }),
    );
  });

  it('marks non-retryable 4xx error FAILED immediately, alerts Mezon, and redacts token', async () => {
    const secret = 'SUPER_SECRET_ACCESS_TOKEN_XYZ';
    const pub = makePublication({
      socialAccount: {
        id: 'acc-1',
        platform: SocialPlatform.threads,
        accountName: '@luc.jd04',
        externalId: '30064053869897733',
        accessToken: secret,
        tokenExpiresAt: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    });

    const threadsAdapter: PublisherAdapter = {
      platform: SocialPlatform.threads,
      publish: jest
        .fn()
        .mockRejectedValue(
          new ThreadsPublishError(`Invalid token ${secret}`, { retryable: false, statusCode: 400 }),
        ),
    };

    const prisma = {
      postPublication: {
        findMany: jest.fn().mockResolvedValue([pub]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      socialAccount: { findFirst: jest.fn() },
    } as unknown as PrismaService;

    const mezonBot = {
      sendPublishFailureAlert: jest.fn().mockResolvedValue(true),
    } as unknown as MezonBotService;

    const cron = new PublishSchedulerCronService(prisma, [threadsAdapter], undefined, mezonBot);
    const summary = await cron.processDuePublications(now);

    expect(summary.failed).toBe(1);
    const updateCall = (prisma.postPublication.update as jest.Mock).mock.calls[0][0];
    expect(updateCall.data.status).toBe(PublicationStatus.failed);
    expect(updateCall.data.lastError).not.toContain(secret);
    expect(updateCall.data.lastError).toContain('[REDACTED]');
    expect(mezonBot.sendPublishFailureAlert).toHaveBeenCalledTimes(1);
  });
});
