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
import { PublicationStatus, SocialPlatform } from '@prisma/client';
import { z } from 'zod';
import { PublicationsService } from './publications.service';
import { TokenRefreshCronService } from './token-refresh-cron.service';

const upsertSocialAccountSchema = z.object({
  platform: z.nativeEnum(SocialPlatform),
  account_name: z.string().trim().min(1, 'account_name không được để trống').max(120),
  external_id: z.string().trim().min(1, 'external_id không được để trống').max(120),
  access_token: z.string().trim().min(1, 'access_token không được để trống'),
  token_expires_at: z.string().datetime().nullable().optional(),
  is_active: z.boolean().optional(),
});

const updateSocialAccountSchema = z
  .object({
    account_name: z.string().trim().min(1).max(120).optional(),
    access_token: z.string().trim().min(1).optional(),
    token_expires_at: z.string().datetime().nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.account_name !== undefined ||
      data.access_token !== undefined ||
      data.token_expires_at !== undefined ||
      data.is_active !== undefined,
    { message: 'Cần cung cấp ít nhất một trường để cập nhật' },
  );

const schedulePublicationSchema = z.object({
  platform: z.nativeEnum(SocialPlatform),
  social_account_id: z.string().uuid().nullable().optional(),
  scheduled_at: z.string().datetime().nullable().optional(),
  status: z.enum([PublicationStatus.pending, PublicationStatus.approved]).optional(),
});

const TIME_SLOT_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const bulkSchedulePublicationsSchema = z.object({
  post_ids: z.array(z.string().uuid()).min(1, 'Cần chọn ít nhất 1 bài viết').max(100),
  platforms: z.array(z.nativeEnum(SocialPlatform)).min(1, 'Cần chọn ít nhất 1 nền tảng').max(2),
  start_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'start_date phải đúng định dạng YYYY-MM-DD')
    .optional(),
  time_slots: z
    .array(z.string().regex(TIME_SLOT_REGEX, 'Khung giờ phải có định dạng HH:mm'))
    .min(1, 'Cần chọn ít nhất 1 khung giờ')
    .max(24),
  timezone_offset_minutes: z.coerce.number().int().min(-840).max(840).optional(),
});

const publishThreadsNowSchema = z.object({
  social_account_id: z.string().uuid().optional(),
});

const inspectTokenSchema = z.object({
  platform: z.enum([SocialPlatform.facebook, SocialPlatform.threads]),
  access_token: z.string().trim().min(1, 'access_token không được để trống'),
});

@Controller('api')
export class PublicationsController {
  constructor(
    private readonly publicationsService: PublicationsService,
    @Optional() private readonly tokenRefreshCron?: TokenRefreshCronService,
  ) {}

  @Get('social-accounts')
  async listAccounts(@Query('platform') rawPlatform?: string) {
    if (rawPlatform !== undefined) {
      const parsed = z.nativeEnum(SocialPlatform).safeParse(rawPlatform);
      if (!parsed.success) {
        throw new BadRequestException('platform không hợp lệ');
      }
      return this.publicationsService.listAccounts(parsed.data);
    }
    return this.publicationsService.listAccounts();
  }

  @Post('social-accounts')
  async upsertAccount(@Body() rawBody: unknown) {
    const parsed = upsertSocialAccountSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.publicationsService.upsertAccount(parsed.data);
  }

  @Post('social-accounts/inspect-token')
  @HttpCode(200)
  async inspectToken(@Body() rawBody: unknown) {
    const parsed = inspectTokenSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.publicationsService.inspectToken(parsed.data);
  }

  @Patch('social-accounts/:id')
  async updateAccount(@Param('id', new ParseUUIDPipe()) id: string, @Body() rawBody: unknown) {
    const parsed = updateSocialAccountSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.publicationsService.updateAccount(id, parsed.data);
  }

  @Delete('social-accounts/:id')
  async deleteAccount(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.publicationsService.deleteAccount(id);
  }

  @Post('social-accounts/:id/refresh-token')
  @HttpCode(200)
  async refreshAccountToken(@Param('id', new ParseUUIDPipe()) id: string) {
    if (!this.tokenRefreshCron) {
      throw new ServiceUnavailableException('TokenRefreshCronService chưa được khởi tạo.');
    }
    return this.tokenRefreshCron.refreshAccountById(id);
  }

  @Get('posts/:id/publications')
  async listForPost(@Param('id', new ParseUUIDPipe()) postId: string) {
    return this.publicationsService.listPublicationsForPost(postId);
  }

  @Post('posts/:id/publications')
  @HttpCode(200)
  async scheduleForPost(@Param('id', new ParseUUIDPipe()) postId: string, @Body() rawBody: unknown) {
    const parsed = schedulePublicationSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.publicationsService.schedulePublication(postId, parsed.data);
  }

  @Post('posts/:id/publications/threads/publish-now')
  @HttpCode(200)
  async publishThreadsNow(
    @Param('id', new ParseUUIDPipe()) postId: string,
    @Body() rawBody: unknown,
  ) {
    const parsed = publishThreadsNowSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.publicationsService.publishThreadsNow(postId, parsed.data.social_account_id);
  }

  @Post('publications/bulk-schedule')
  @HttpCode(200)
  async bulkSchedule(@Body() rawBody: unknown) {
    const parsed = bulkSchedulePublicationsSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.publicationsService.bulkSchedulePublications(parsed.data);
  }

  @Post('publications/:id/retry')
  @HttpCode(200)
  async retry(@Param('id', new ParseUUIDPipe()) publicationId: string) {
    return this.publicationsService.retryPublication(publicationId);
  }

  @Post('publications/:id/publish-now')
  @HttpCode(200)
  async publishNow(
    @Param('id', new ParseUUIDPipe()) publicationId: string,
    @Query('async') asyncFlag?: string,
  ) {
    return this.publicationsService.publishNow(publicationId, {
      async: asyncFlag === '1' || asyncFlag === 'true',
    });
  }

  @Delete('publications/:id')
  async deletePublication(@Param('id', new ParseUUIDPipe()) publicationId: string) {
    return this.publicationsService.deletePublication(publicationId);
  }
}
