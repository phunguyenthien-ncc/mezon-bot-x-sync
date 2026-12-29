import { PostStatus, PublicationStatus } from '@prisma/client';
import { PostsService } from '../src/posts/posts.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('PostsService.listPosts sorting & statusCounts', () => {
  const createMockPrisma = () => {
    const findMany = jest.fn().mockReturnValue('findManyPromise');
    const count = jest.fn().mockReturnValue('countPromise');
    const groupBy = jest.fn().mockReturnValue('groupByPromise');
    const $transaction = jest.fn().mockResolvedValue([
      [],
      5,
      [
        { status: PostStatus.pending, _count: { _all: 3 } },
        { status: PostStatus.scheduled, _count: { _all: 1 } },
        { status: PostStatus.posted, _count: { _all: 4 } },
      ],
      4,
    ]);

    const prisma = {
      post: { findMany, count, groupBy },
      $transaction,
    } as unknown as PrismaService;

    return { prisma, findMany, count, groupBy, $transaction };
  };

  it('defaults to priority sort (pending -> scheduled -> posted -> ignored) and returns statusCounts', async () => {
    const { prisma, findMany, groupBy } = createMockPrisma();
    const service = new PostsService(prisma);

    const result = await service.listPosts({ page: 1, limit: 20, status: PostStatus.pending });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { status: 'asc' },
          { postedAt: { sort: 'desc', nulls: 'last' } },
          { createdAt: 'desc' },
        ],
      }),
    );
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['status'],
        where: {},
      }),
    );
    expect(result.statusCounts).toEqual({
      all: 8,
      pending: 3,
      scheduled: 1,
      posted: 4,
      ignored: 0,
    });
  });

  it('supports priority_oldest, newest, oldest, author_asc, and author_desc sorts', async () => {
    const { prisma, findMany } = createMockPrisma();
    const service = new PostsService(prisma);

    await service.listPosts({ page: 1, limit: 20, sort: 'priority_oldest' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      }),
    );

    await service.listPosts({ page: 1, limit: 20, sort: 'newest' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: 'desc' },
      }),
    );

    await service.listPosts({ page: 1, limit: 20, sort: 'oldest' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: 'asc' },
      }),
    );

    await service.listPosts({ page: 1, limit: 20, sort: 'author_asc' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: [{ authorName: 'asc' }, { createdAt: 'desc' }],
      }),
    );

    await service.listPosts({ page: 1, limit: 20, sort: 'author_desc' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: [{ authorName: 'desc' }, { createdAt: 'desc' }],
      }),
    );
  });

  it('includes posts published on Facebook/Threads when filtering status=posted', async () => {
    const { prisma, findMany } = createMockPrisma();
    const service = new PostsService(prisma);

    await service.listPosts({ page: 1, limit: 20, status: PostStatus.posted });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            {},
            {
              OR: [
                { status: PostStatus.posted },
                { publications: { some: { status: PublicationStatus.published } } },
              ],
            },
          ],
        },
      }),
    );
  });
});
