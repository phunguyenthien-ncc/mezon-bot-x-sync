import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PostStatus } from '@prisma/client';
import { AlarmsService } from '../src/alarms/alarms.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('AlarmsService (MX-09)', () => {
  it('throws NotFoundException when post does not exist', async () => {
    const prisma = {
      post: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    const service = new AlarmsService(prisma);
    await expect(
      service.upsertAlarm('missing-id', {
        alarm_time: '09:30',
        scheduled_date: '2026-12-23',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects invalid calendar date like 2026-02-30', async () => {
    const prisma = {
      post: { findUnique: jest.fn().mockResolvedValue({ id: 'p-1', authorMezonId: 'u-1' }) },
    } as unknown as PrismaService;

    const service = new AlarmsService(prisma);
    await expect(
      service.upsertAlarm('p-1', {
        alarm_time: '09:30',
        scheduled_date: '2026-02-30',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects enabled alarm without scheduled_date or repeat_days', async () => {
    const prisma = {
      post: { findUnique: jest.fn().mockResolvedValue({ id: 'p-1', authorMezonId: 'u-1' }) },
    } as unknown as PrismaService;

    const service = new AlarmsService(prisma);
    await expect(
      service.upsertAlarm('p-1', {
        alarm_time: '09:30',
        repeat_days: [],
        scheduled_date: null,
        is_enabled: true,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('upserts alarm, deduplicates repeat_days, and transitions pending -> scheduled', async () => {
    const postUpdate = jest.fn().mockResolvedValue({});
    const alarmUpsert = jest.fn().mockResolvedValue({
      id: 'a-1',
      postId: 'p-1',
      alarmTime: '09:30',
      repeatDays: [1, 3, 5],
      isEnabled: true,
    });

    const prisma = {
      post: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'p-1',
          authorMezonId: 'author-1',
          status: PostStatus.pending,
        }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          postAlarm: { upsert: alarmUpsert },
          post: { update: postUpdate },
        }),
      ),
    } as unknown as PrismaService;

    const service = new AlarmsService(prisma);
    const result = await service.upsertAlarm('p-1', {
      alarm_time: '09:30',
      repeat_days: [5, 1, 3, 1],
      is_enabled: true,
    });

    expect(result.alarmTime).toBe('09:30');
    expect(alarmUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          targetMezonUserId: 'author-1',
          repeatDays: [1, 3, 5],
        }),
      }),
    );
    expect(postUpdate).toHaveBeenCalledWith({
      where: { id: 'p-1' },
      data: { status: PostStatus.scheduled },
    });
  });
});
