import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { PostStatus } from '@prisma/client';
import { z } from 'zod';
import { PostsService } from './posts.service';

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
};

const isValidHttpUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const booleanQuerySchema = z.preprocess(
  emptyToUndefined,
  z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .optional(),
);

const POST_SORT_VALUES = [
  'priority',
  'priority_oldest',
  'newest',
  'oldest',
  'author_asc',
  'author_desc',
] as const;

const listPostsQuerySchema = z.object({
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).default(1)),
  limit: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(20)),
  status: z.preprocess(emptyToUndefined, z.nativeEnum(PostStatus).optional()),
  is_duplicate: booleanQuerySchema,
  search: z.preprocess(emptyToUndefined, z.string().trim().max(200).optional()),
  sort: z.preprocess(emptyToUndefined, z.enum(POST_SORT_VALUES).optional()),
});

const updatePostSchema = z
  .object({
    final_content: z.string().optional(),
    include_url: z.boolean().optional(),
    custom_url: z
      .union([z.null(), z.string().trim().transform((value) => (value === '' ? null : value))])
      .refine((value) => value === null || isValidHttpUrl(value), {
        message: 'custom_url phải là URL http/https hợp lệ',
      })
      .optional(),
    status: z.nativeEnum(PostStatus).optional(),
  })
  .refine(
    (data) =>
      data.final_content !== undefined ||
      data.include_url !== undefined ||
      data.custom_url !== undefined ||
      data.status !== undefined,
    { message: 'Cần cung cấp ít nhất một trường để cập nhật' },
  );

const bulkDeleteQueueSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(100).optional(),
    all: z.boolean().optional(),
    status: z.enum([PostStatus.pending, PostStatus.scheduled]).optional(),
  })
  .refine((data) => Boolean(data.ids?.length) !== Boolean(data.all), {
    message: 'Cần cung cấp danh sách ids hoặc all=true (không truyền đồng thời cả hai)',
  });

@Controller('api/posts')
export class PostsController {
  constructor(private readonly postsService: PostsService) {}

  @Get()
  async list(@Query() rawQuery: Record<string, unknown>) {
    const parsed = listPostsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.postsService.listPosts({
      page: parsed.data.page,
      limit: parsed.data.limit,
      status: parsed.data.status,
      isDuplicate: parsed.data.is_duplicate,
      search: parsed.data.search,
      ...(parsed.data.sort ? { sort: parsed.data.sort } : {}),
    });
  }

  @Post('bulk-delete')
  @HttpCode(200)
  async bulkDeleteQueue(@Body() rawBody: unknown) {
    const parsed = bulkDeleteQueueSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.postsService.bulkDeleteQueuePosts(parsed.data);
  }

  @Get(':id')
  async getById(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.postsService.getPostById(id);
  }

  @Patch(':id')
  async update(@Param('id', new ParseUUIDPipe()) id: string, @Body() rawBody: unknown) {
    const parsed = updatePostSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.postsService.updatePost(id, parsed.data);
  }
}
