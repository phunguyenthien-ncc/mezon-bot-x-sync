import { PostStatus, Prisma } from '@prisma/client';
import { PostsService } from '../src/posts/posts.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('PostsService deduplication', () => {
  it('returns existing post on hard duplicate mezonMessageId (DD-01)', async () => {
    const existing = {
      id: '11111111-1111-1111-1111-111111111111',
      mezonMessageId: 'msg-1',
    };
    const prisma = {
      post: {
        findUnique: jest.fn().mockResolvedValue(existing),
        findFirst: jest.fn(),
        create: jest.fn(),
      },
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    const result = await service.ingestFromMezon({
      mezonMessageId: 'msg-1',
      mezonChannelId: 'ch-1',
      authorMezonId: 'u-1',
      authorName: 'Tester',
      rawContent: 'Hello X',
      attachments: [],
    });

    expect(result.created).toBe(false);
    expect(result.post).toBe(existing);
    expect(prisma.post.create).not.toHaveBeenCalled();
  });

  it('handles P2002 race condition gracefully (DD-01)', async () => {
    const existing = { id: '11111111-1111-1111-1111-111111111111', mezonMessageId: 'msg-race' };
    const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
      code: 'P2002',
      clientVersion: '5.22.0',
    });

    const prisma = {
      post: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(p2002),
        findUniqueOrThrow: jest.fn().mockResolvedValue(existing),
      },
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    const result = await service.ingestFromMezon({
      mezonMessageId: 'msg-race',
      mezonChannelId: 'ch-1',
      authorMezonId: 'u-1',
      authorName: 'Tester',
      rawContent: 'Hello X',
      attachments: [],
    });

    expect(result.created).toBe(false);
    expect(result.post).toBe(existing);
  });

  it('marks soft duplicate when contentHash matches earlier post (DD-02)', async () => {
    const prisma = {
      post: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue({ id: 'orig-id' }),
        create: jest.fn().mockImplementation(async ({ data }) => ({
          id: 'new-id',
          ...data,
        })),
      },
    } as unknown as PrismaService;

    const service = new PostsService(prisma);
    const result = await service.ingestFromMezon({
      mezonMessageId: 'msg-2',
      mezonChannelId: 'ch-1',
      authorMezonId: 'u-2',
      authorName: 'Author 2',
      rawContent: '  🔥 Hello X  ',
      attachments: [],
    });

    expect(result.created).toBe(true);
    expect(result.post.isDuplicate).toBe(true);
    expect(result.post.duplicateOfId).toBe('orig-id');
    expect(result.post.status).toBe(PostStatus.pending);
  });
});
