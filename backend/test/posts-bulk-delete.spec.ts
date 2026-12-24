import { PostStatus } from '@prisma/client';
import { PostsService } from '../src/posts/posts.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('PostsService.bulkDeleteQueuePosts', () => {
  it('deletes only queued posts matching given ids', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 2 });
    const prisma = {
      post: { deleteMany },
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    const result = await service.bulkDeleteQueuePosts({
      ids: ['post-1', 'post-2'],
    });

    expect(result).toEqual({ deletedCount: 2 });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['post-1', 'post-2'] },
        status: { in: [PostStatus.pending, PostStatus.scheduled] },
      },
    });
  });

  it('deletes all queued posts when all=true', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 7 });
    const prisma = {
      post: { deleteMany },
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    const result = await service.bulkDeleteQueuePosts({ all: true });

    expect(result).toEqual({ deletedCount: 7 });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        status: { in: [PostStatus.pending, PostStatus.scheduled] },
      },
    });
  });

  it('restricts to specific queue status when provided', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 3 });
    const prisma = {
      post: { deleteMany },
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    const result = await service.bulkDeleteQueuePosts({
      all: true,
      status: PostStatus.scheduled,
    });

    expect(result).toEqual({ deletedCount: 3 });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        status: { in: [PostStatus.scheduled] },
      },
    });
  });

  it('returns 0 without calling prisma when ids is empty and all is false', async () => {
    const deleteMany = jest.fn();
    const prisma = {
      post: { deleteMany },
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    const result = await service.bulkDeleteQueuePosts({ ids: [] });

    expect(result).toEqual({ deletedCount: 0 });
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
