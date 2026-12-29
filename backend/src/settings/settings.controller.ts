import { BadRequestException, Body, Controller, Get, Patch } from '@nestjs/common';
import { z } from 'zod';
import { SettingsService } from './settings.service';

const isValidHttpUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const updateClanInviteSettingsSchema = z
  .object({
    clan_invite_url: z
      .union([z.null(), z.string().trim().transform((value) => (value === '' ? null : value))])
      .refine((value) => value === null || isValidHttpUrl(value), {
        message: 'clan_invite_url phải là URL http/https hợp lệ',
      })
      .optional(),
    clan_invite_prefix: z
      .string()
      .max(120, 'Chữ dẫn tối đa 120 ký tự')
      .transform((value) => value.trim())
      .optional(),
    social_footer_enabled: z.boolean().optional(),
    social_footer_text: z
      .string()
      .max(500, 'Nội dung cuối bài Facebook/Threads tối đa 500 ký tự')
      .transform((value) => value.trim())
      .optional(),
  })
  .refine(
    (data) =>
      data.clan_invite_url !== undefined ||
      data.clan_invite_prefix !== undefined ||
      data.social_footer_enabled !== undefined ||
      data.social_footer_text !== undefined,
    { message: 'Cần cung cấp ít nhất một trường để cập nhật' },
  );

@Controller('api/settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('clan-invite')
  async getClanInvite() {
    return this.settingsService.getClanInviteSettings();
  }

  @Patch('clan-invite')
  async updateClanInvite(@Body() rawBody: unknown) {
    const parsed = updateClanInviteSettingsSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.settingsService.updateClanInviteSettings(parsed.data);
  }
}
