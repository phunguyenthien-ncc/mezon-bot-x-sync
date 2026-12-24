import { PostStatus, Prisma } from '@prisma/client';
import type { ChannelMessage } from 'mezon-sdk';
import type { AppConfig } from '../src/config/app-config';
import { MezonBotService } from '../src/mezon/mezon-bot.service';
import { PostsController } from '../src/posts/posts.controller';
import { PostsService } from '../src/posts/posts.service';
import type { PrismaService } from '../src/prisma/prisma.service';

interface StoredPost {
  id: string;
  mezonMessageId: string;
  mezonChannelId: string;
  authorMezonId: string;
  authorName: string;
  rawContent: string;
  finalContent: string;
  contentHash: string;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  includeUrl: boolean;
  customUrl: string | null;
  attachments: unknown;
  status: PostStatus;
  createdAt: Date;
  postedAt: Date | null;
}

function createInMemoryPrisma() {
  const rows: StoredPost[] = [];
  let seq = 0;

  const findPost = (where: {
    id?: string;
    mezonMessageId?: string;
    contentHash?: string;
    isDuplicate?: boolean;
    status?: PostStatus;
  }) =>
    rows.filter((row) => {
      if (where.id !== undefined && row.id !== where.id) return false;
      if (where.mezonMessageId !== undefined && row.mezonMessageId !== where.mezonMessageId) {
        return false;
      }
      if (where.contentHash !== undefined && row.contentHash !== where.contentHash) return false;
      if (where.isDuplicate !== undefined && row.isDuplicate !== where.isDuplicate) return false;
      if (where.status !== undefined && row.status !== where.status) return false;
      return true;
    });

  const postDelegate = {
    findUnique: jest.fn(async ({ where }: { where: { id?: string; mezonMessageId?: string } }) => {
      return findPost(where)[0] ?? null;
    }),
    findUniqueOrThrow: jest.fn(async ({ where }: { where: { mezonMessageId: string } }) => {
      const found = findPost(where)[0];
      if (!found) throw new Error('Not found');
      return found;
    }),
    findFirst: jest.fn(
      async ({
        where,
        orderBy,
      }: {
        where: { contentHash?: string };
        orderBy?: { createdAt: 'asc' | 'desc' };
      }) => {
        const matched = [...findPost(where)];
        if (orderBy?.createdAt === 'asc') {
          matched.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        }
        return matched[0] ?? null;
      },
    ),
    create: jest.fn(
      async ({
        data,
      }: {
        data: Omit<StoredPost, 'id' | 'includeUrl' | 'customUrl' | 'createdAt' | 'postedAt'>;
      }) => {
        if (rows.some((r) => r.mezonMessageId === data.mezonMessageId)) {
          throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: '5.22.0',
          });
        }
        seq += 1;
        const created: StoredPost = {
          ...data,
          id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
          includeUrl: false,
          customUrl: null,
          createdAt: new Date(Date.UTC(2026, 11, 23, 8, 0, seq)),
          postedAt: null,
        };
        rows.push(created);
        return created;
      },
    ),
    findMany: jest.fn(
      async ({
        where,
        skip = 0,
        take = 20,
      }: {
        where?: { isDuplicate?: boolean; status?: PostStatus };
        skip?: number;
        take?: number;
      }) => {
        const matched = [...findPost(where ?? {})].sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
        );
        return matched.slice(skip, skip + take).map((row) => {
          const orig = row.duplicateOfId ? rows.find((r) => r.id === row.duplicateOfId) : null;
          return {
            ...row,
            alarm: null,
            duplicateOf: orig
              ? { id: orig.id, authorName: orig.authorName, createdAt: orig.createdAt }
              : null,
          };
        });
      },
    ),
    count: jest.fn(async ({ where }: { where?: { isDuplicate?: boolean; status?: PostStatus } }) => {
      return findPost(where ?? {}).length;
    }),
    groupBy: jest.fn(
      async ({ where }: { where?: { isDuplicate?: boolean; status?: PostStatus } }) => {
        const matched = findPost(where ?? {});
        const counts = new Map<PostStatus, number>();
        for (const row of matched) {
          counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
        }
        return Array.from(counts.entries()).map(([status, count]) => ({
          status,
          _count: { _all: count },
        }));
      },
    ),
  };

  const prisma = {
    post: postDelegate,
    $transaction: jest.fn(async (ops: Array<Promise<unknown>>) => Promise.all(ops)),
  } as unknown as PrismaService;

  return { prisma, rows };
}

describe('Deduplication Flow End-to-End (MX-21)', () => {
  const config: AppConfig = {
    port: 3001,
    appPublicUrl: 'http://localhost:5173',
    corsOrigin: 'http://localhost:5173',
    timezone: 'Asia/Ho_Chi_Minh',
    databaseUrl: 'postgresql://postgres:postgres@localhost:5432/mezon_x_sync?schema=public',
    mezon: {
      botId: '999999999999999999',
      token: 'test-token',
      host: 'gw.mezon.ai',
      port: '443',
      listenChannelIds: ['111111111111111111'],
      commandPrefix: '!post',
    },
    llm: null,
  };

  const makeMessage = (overrides: Partial<ChannelMessage>): ChannelMessage =>
    ({
      id: 'evt-default',
      message_id: 'msg-default',
      channel_id: '111111111111111111',
      sender_id: '222222222222222222',
      display_name: 'An',
      content: { t: 'Nội dung mặc định' },
      attachments: [],
      ...overrides,
    }) as unknown as ChannelMessage;

  it('ignores repeated Mezon event with identical mezon_message_id (DD-01)', async () => {
    const { prisma, rows } = createInMemoryPrisma();
    const postsService = new PostsService(prisma);
    const bot = new MezonBotService(config, postsService);

    const event = makeMessage({
      message_id: 'mezon-evt-100',
      content: { t: '!post Ra mắt tính năng mới trên Mezon!' },
    });

    await bot.handleChannelMessage(event);
    await bot.handleChannelMessage(event);

    expect(rows).toHaveLength(1);
    expect(rows[0].mezonMessageId).toBe('mezon-evt-100');
    expect(rows[0].isDuplicate).toBe(false);
  });

  it('flags soft duplicates across identical or differently formatted text and exposes them via GET /api/posts?is_duplicate=true (DD-02)', async () => {
    const { prisma, rows } = createInMemoryPrisma();
    const postsService = new PostsService(prisma);
    const postsController = new PostsController(postsService);
    const bot = new MezonBotService(config, postsService);

    await bot.handleChannelMessage(
      makeMessage({
        message_id: 'msg-1',
        display_name: 'An',
        content: { t: '!post Ra mắt tính năng đồng bộ Mezon sang X!' },
      }),
    );

    // Exact duplicate text from another message
    await bot.handleChannelMessage(
      makeMessage({
        message_id: 'msg-2',
        display_name: 'Phú',
        content: { t: '!post Ra mắt tính năng đồng bộ Mezon sang X!' },
      }),
    );

    // Normalized duplicate (different case, extra whitespace/newlines, emojis)
    await bot.handleChannelMessage(
      makeMessage({
        message_id: 'msg-3',
        display_name: 'Lực',
        content: { t: '!post   🚀  RA MẮT   tính năng\nđồng bộ Mezon sang X! 🔥  ' },
      }),
    );

    // Unrelated post
    await bot.handleChannelMessage(
      makeMessage({
        message_id: 'msg-4',
        display_name: 'An',
        content: { t: '!post Bài viết hoàn toàn khác biệt' },
      }),
    );

    expect(rows).toHaveLength(4);
    expect(rows[0].isDuplicate).toBe(false);
    expect(rows[0].duplicateOfId).toBeNull();

    expect(rows[1].isDuplicate).toBe(true);
    expect(rows[1].duplicateOfId).toBe(rows[0].id);

    expect(rows[2].isDuplicate).toBe(true);
    expect(rows[2].duplicateOfId).toBe(rows[0].id);

    expect(rows[3].isDuplicate).toBe(false);

    const duplicatesOnly = await postsController.list({ is_duplicate: 'true' });
    expect(duplicatesOnly.total).toBe(2);
    expect(duplicatesOnly.items.map((item) => item.mezonMessageId)).toEqual(['msg-3', 'msg-2']);
    expect(duplicatesOnly.items[0].duplicateOf).toEqual({
      id: rows[0].id,
      authorName: 'An',
      createdAt: rows[0].createdAt,
    });
  });

  it('does not falsely flag image-only messages (empty text) as duplicates', async () => {
    const { prisma, rows } = createInMemoryPrisma();
    const postsService = new PostsService(prisma);
    const bot = new MezonBotService(config, postsService);

    await bot.handleChannelMessage(
      makeMessage({
        message_id: 'img-1',
        content: { t: '!post' },
        attachments: [{ url: 'https://cdn.mezon.ai/1.png', filetype: 'image/png', filename: '1.png' }],
      }),
    );
    await bot.handleChannelMessage(
      makeMessage({
        message_id: 'img-2',
        content: { t: '!post   ' },
        attachments: [{ url: 'https://cdn.mezon.ai/2.png', filetype: 'image/png', filename: '2.png' }],
      }),
    );

    expect(rows).toHaveLength(2);
    expect(rows[0].isDuplicate).toBe(false);
    expect(rows[1].isDuplicate).toBe(false);
  });
});
