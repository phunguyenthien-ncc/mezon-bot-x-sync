import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PostStatus } from '@prisma/client';
import { PostsController } from '../src/posts/posts.controller';
import type { PostsService } from '../src/posts/posts.service';

describe('PostsController (MX-06)', () => {
  const createMockService = () => ({
    listPosts: jest.fn(),
    getPostById: jest.fn(),
    updatePost: jest.fn(),
  });

  it('uses default pagination when no query params are provided', async () => {
    const service = createMockService();
    const expected = { items: [], total: 0, page: 1, limit: 20, totalPages: 1 };
    service.listPosts.mockResolvedValue(expected);

    const controller = new PostsController(service as unknown as PostsService);
    const result = await controller.list({});

    expect(result).toBe(expected);
    expect(service.listPosts).toHaveBeenCalledWith({
      page: 1,
      limit: 20,
      status: undefined,
      isDuplicate: undefined,
      search: undefined,
    });
  });

  it('parses status, is_duplicate, search, page, and limit filters', async () => {
    const service = createMockService();
    service.listPosts.mockResolvedValue({ items: [], total: 0, page: 2, limit: 10, totalPages: 1 });

    const controller = new PostsController(service as unknown as PostsService);
    await controller.list({
      page: '2',
      limit: '10',
      status: 'scheduled',
      is_duplicate: 'true',
      search: '  mezon  ',
    });

    expect(service.listPosts).toHaveBeenCalledWith({
      page: 2,
      limit: 10,
      status: PostStatus.scheduled,
      isDuplicate: true,
      search: 'mezon',
    });
  });

  it('rejects invalid status or out-of-range pagination', async () => {
    const service = createMockService();
    const controller = new PostsController(service as unknown as PostsService);

    await expect(controller.list({ status: 'unknown' })).rejects.toThrow(BadRequestException);
    await expect(controller.list({ limit: '500' })).rejects.toThrow(BadRequestException);
    await expect(controller.list({ is_duplicate: 'maybe' })).rejects.toThrow(BadRequestException);
  });

  it('returns post detail by id and propagates NotFoundException', async () => {
    const service = createMockService();
    const post = { id: '11111111-1111-4111-8111-111111111111', rawContent: 'Hello' };
    service.getPostById
      .mockResolvedValueOnce(post)
      .mockRejectedValueOnce(new NotFoundException('Không tìm thấy'));

    const controller = new PostsController(service as unknown as PostsService);
    await expect(controller.getById(post.id)).resolves.toBe(post);
    await expect(controller.getById('22222222-2222-4222-8222-222222222222')).rejects.toThrow(
      NotFoundException,
    );
  });
});
