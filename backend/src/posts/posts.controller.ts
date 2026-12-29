import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Optional,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PostStatus, PublicationStatus } from '@prisma/client';
import { z } from 'zod';
import { LlmService } from './llm.service';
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

const PLATFORM_FILTER_VALUES = ['x', 'facebook', 'threads'] as const;

const listPostsQuerySchema = z.object({
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).default(1)),
  limit: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(20)),
  status: z.preprocess(emptyToUndefined, z.nativeEnum(PostStatus).optional()),
  is_duplicate: booleanQuerySchema,
  search: z.preprocess(emptyToUndefined, z.string().trim().max(200).optional()),
  sort: z.preprocess(emptyToUndefined, z.enum(POST_SORT_VALUES).optional()),
  platform: z.preprocess(emptyToUndefined, z.enum(PLATFORM_FILTER_VALUES).optional()),
  publication_status: z.preprocess(
    emptyToUndefined,
    z.nativeEnum(PublicationStatus).optional(),
  ),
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
    include_clan_invite: z.boolean().optional(),
    status: z.nativeEnum(PostStatus).optional(),
  })
  .refine(
    (data) =>
      data.final_content !== undefined ||
      data.include_url !== undefined ||
      data.custom_url !== undefined ||
      data.include_clan_invite !== undefined ||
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

const summarizePostSchema = z.object({
  content: z.string().max(10_000).optional(),
  platform: z.enum(PLATFORM_FILTER_VALUES).default('x'),
  previous_summary: z.string().max(5_000).optional(),
  feedback: z.string().trim().max(1_000).optional(),
});

@Controller('api/posts')
export class PostsController {
  constructor(
    private readonly postsService: PostsService,
    @Optional() private readonly llmService?: LlmService,
  ) {}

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
      ...(parsed.data.platform ? { platform: parsed.data.platform } : {}),
      ...(parsed.data.publication_status
        ? { publicationStatus: parsed.data.publication_status }
        : {}),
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

  @Delete(':id')
  async remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.postsService.deletePost(id);
  }

  @Post(':id/summarize')
  @HttpCode(200)
  async summarize(@Param('id', new ParseUUIDPipe()) id: string, @Body() rawBody: unknown) {
    if (!this.llmService) {
      throw new ServiceUnavailableException('Dịch vụ AI tóm tắt chưa sẵn sàng.');
    }
    const parsed = summarizePostSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const post = await this.postsService.getPostById(id);
    const sourceText =
      parsed.data.content?.trim() || post.rawContent?.trim() || post.finalContent?.trim() || '';

    return this.llmService.summarizePost({
      sourceText,
      platform: parsed.data.platform,
      previousSummary: parsed.data.previous_summary,
      feedback: parsed.data.feedback,
    });
  }
}
