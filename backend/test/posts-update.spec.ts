import { NotFoundException } from '@nestjs/common';
import { PostStatus } from '@prisma/client';
import { PostsService } from '../src/posts/posts.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('PostsService.updatePost (MX-07)', () => {
  it('throws NotFoundException when post does not exist', async () => {
    const prisma = {
      post: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    await expect(service.updatePost('missing-id', { final_content: 'abc' })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('sets postedAt and disables active alarm when status becomes posted', async () => {
    const postUpdate = jest.fn().mockResolvedValue({
      id: 'post-1',
      status: PostStatus.posted,
      alarm: { id: 'alarm-1', isEnabled: true },
    });
    const alarmUpdate = jest.fn().mockResolvedValue({ id: 'alarm-1', isEnabled: false });

    const prisma = {
      post: {
        findUnique: jest.fn().mockResolvedValue({ id: 'post-1', status: PostStatus.scheduled }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          post: { update: postUpdate },
          postAlarm: { update: alarmUpdate },
        }),
      ),
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    const updated = await service.updatePost('post-1', { status: PostStatus.posted });

    expect(postUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'post-1' },
        data: expect.objectContaining({
          status: PostStatus.posted,
          postedAt: expect.any(Date),
        }),
      }),
    );
    expect(alarmUpdate).toHaveBeenCalledWith({
      where: { postId: 'post-1' },
      data: { isEnabled: false },
    });
    expect(updated.alarm?.isEnabled).toBe(false);
  });
});
