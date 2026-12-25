import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PostStatus } from '@prisma/client';
import { PostsController } from '../src/posts/posts.controller';
import type { PostsService } from '../src/posts/posts.service';

describe('PostsController (MX-06)', () => {
  const createMockService = () => ({
    listPosts: jest.fn(),
    getPostById: jest.fn(),
    updatePost: jest.fn(),
    bulkDeleteQueuePosts: jest.fn(),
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

  it('parses status, is_duplicate, search, sort, page, and limit filters', async () => {
    const service = createMockService();
    service.listPosts.mockResolvedValue({ items: [], total: 0, page: 2, limit: 10, totalPages: 1 });

    const controller = new PostsController(service as unknown as PostsService);
    await controller.list({
      page: '2',
      limit: '10',
      status: 'scheduled',
      is_duplicate: 'true',
      search: '  mezon  ',
      sort: 'priority_oldest',
    });

    expect(service.listPosts).toHaveBeenCalledWith({
      page: 2,
      limit: 10,
      status: PostStatus.scheduled,
      isDuplicate: true,
      search: 'mezon',
      sort: 'priority_oldest',
    });
  });

  it('rejects invalid status, sort, or out-of-range pagination', async () => {
    const service = createMockService();
    const controller = new PostsController(service as unknown as PostsService);

    await expect(controller.list({ status: 'unknown' })).rejects.toThrow(BadRequestException);
    await expect(controller.list({ sort: 'random' })).rejects.toThrow(BadRequestException);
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

  describe('PATCH /api/posts/:id (MX-07)', () => {
    it('updates final_content, include_url, custom_url, and status', async () => {
      const service = createMockService();
      const postId = '11111111-1111-4111-8111-111111111111';
      const updated = { id: postId, finalContent: 'Updated', status: PostStatus.posted };
      service.updatePost.mockResolvedValue(updated);

      const controller = new PostsController(service as unknown as PostsService);
      const result = await controller.update(postId, {
        final_content: 'Updated',
        include_url: true,
        custom_url: 'https://mezon.ai/blog/post-1',
        include_clan_invite: false,
        status: 'posted',
      });

      expect(result).toBe(updated);
      expect(service.updatePost).toHaveBeenCalledWith(postId, {
        final_content: 'Updated',
        include_url: true,
        custom_url: 'https://mezon.ai/blog/post-1',
        include_clan_invite: false,
        status: PostStatus.posted,
      });
    });

    it('normalizes empty custom_url string to null', async () => {
      const service = createMockService();
      const postId = '11111111-1111-4111-8111-111111111111';
      service.updatePost.mockResolvedValue({ id: postId, customUrl: null });

      const controller = new PostsController(service as unknown as PostsService);
      await controller.update(postId, { include_url: false, custom_url: '   ' });

      expect(service.updatePost).toHaveBeenCalledWith(postId, {
        include_url: false,
        custom_url: null,
      });
    });

    it('rejects empty body, invalid URL, or invalid status', async () => {
      const service = createMockService();
      const postId = '11111111-1111-4111-8111-111111111111';
      const controller = new PostsController(service as unknown as PostsService);

      await expect(controller.update(postId, {})).rejects.toThrow(BadRequestException);
      await expect(
        controller.update(postId, { custom_url: 'javascript:alert(1)' }),
      ).rejects.toThrow(BadRequestException);
      await expect(controller.update(postId, { status: 'archived' })).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('POST /api/posts/bulk-delete', () => {
    it('deletes selected queued post ids', async () => {
      const service = createMockService();
      const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
      service.bulkDeleteQueuePosts.mockResolvedValue({ deletedCount: 2 });

      const controller = new PostsController(service as unknown as PostsService);
      const result = await controller.bulkDeleteQueue({ ids });

      expect(result).toEqual({ deletedCount: 2 });
      expect(service.bulkDeleteQueuePosts).toHaveBeenCalledWith({ ids });
    });

    it('deletes all queued posts with optional queue status filter', async () => {
      const service = createMockService();
      service.bulkDeleteQueuePosts.mockResolvedValue({ deletedCount: 5 });

      const controller = new PostsController(service as unknown as PostsService);
      const result = await controller.bulkDeleteQueue({ all: true, status: 'pending' });

      expect(result).toEqual({ deletedCount: 5 });
      expect(service.bulkDeleteQueuePosts).toHaveBeenCalledWith({
        all: true,
        status: PostStatus.pending,
      });
    });

    it('rejects invalid payloads (empty, non-uuid, both ids and all, non-queue status)', async () => {
      const service = createMockService();
      const controller = new PostsController(service as unknown as PostsService);

      await expect(controller.bulkDeleteQueue({})).rejects.toThrow(BadRequestException);
      await expect(controller.bulkDeleteQueue({ ids: [] })).rejects.toThrow(BadRequestException);
      await expect(controller.bulkDeleteQueue({ ids: ['not-a-uuid'] })).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        controller.bulkDeleteQueue({
          ids: ['11111111-1111-4111-8111-111111111111'],
          all: true,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(controller.bulkDeleteQueue({ all: true, status: 'posted' })).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});
