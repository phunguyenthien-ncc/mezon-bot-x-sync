import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const DEFAULT_SETTING_ID = 'default';
export const DEFAULT_CLAN_INVITE_URL = 'https://mzlk.me/jA9lQB1y';
export const DEFAULT_CLAN_INVITE_PREFIX =
  'Tham gia cộng đồng để khám phá thêm nhiều địa điểm ăn uống, vui chơi do người bản địa chia sẻ:';

export interface ClanInviteSettingsDto {
  clanInviteUrl: string | null;
  clanInvitePrefix: string;
  updatedAt: string | null;
}

export interface UpdateClanInviteSettingsInput {
  clan_invite_url?: string | null;
  clan_invite_prefix?: string;
}

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getClanInviteSettings(): Promise<ClanInviteSettingsDto> {
    const setting = await this.prisma.appSetting.findUnique({
      where: { id: DEFAULT_SETTING_ID },
    });

    if (!setting) {
      return {
        clanInviteUrl: DEFAULT_CLAN_INVITE_URL,
        clanInvitePrefix: DEFAULT_CLAN_INVITE_PREFIX,
        updatedAt: null,
      };
    }

    return {
      clanInviteUrl: setting.clanInviteUrl,
      clanInvitePrefix: setting.clanInvitePrefix,
      updatedAt: setting.updatedAt.toISOString(),
    };
  }

  async updateClanInviteSettings(
    input: UpdateClanInviteSettingsInput,
  ): Promise<ClanInviteSettingsDto> {
    const updateData: { clanInviteUrl?: string | null; clanInvitePrefix?: string } = {};
    if (input.clan_invite_url !== undefined) {
      updateData.clanInviteUrl = input.clan_invite_url;
    }
    if (input.clan_invite_prefix !== undefined) {
      updateData.clanInvitePrefix = input.clan_invite_prefix;
    }

    const saved = await this.prisma.appSetting.upsert({
      where: { id: DEFAULT_SETTING_ID },
      create: {
        id: DEFAULT_SETTING_ID,
        clanInviteUrl:
          input.clan_invite_url === undefined ? DEFAULT_CLAN_INVITE_URL : input.clan_invite_url,
        clanInvitePrefix: input.clan_invite_prefix ?? DEFAULT_CLAN_INVITE_PREFIX,
      },
      update: updateData,
    });

    return {
      clanInviteUrl: saved.clanInviteUrl,
      clanInvitePrefix: saved.clanInvitePrefix,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }
}
