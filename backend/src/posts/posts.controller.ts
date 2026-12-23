import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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

const booleanQuerySchema = z.preprocess(
  emptyToUndefined,
  z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .optional(),
);

const listPostsQuerySchema = z.object({
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).default(1)),
  limit: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(20)),
  status: z.preprocess(emptyToUndefined, z.nativeEnum(PostStatus).optional()),
  is_duplicate: booleanQuerySchema,
  search: z.preprocess(emptyToUndefined, z.string().trim().max(200).optional()),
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
    });
  }

  @Get(':id')
  async getById(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.postsService.getPostById(id);
  }
}
