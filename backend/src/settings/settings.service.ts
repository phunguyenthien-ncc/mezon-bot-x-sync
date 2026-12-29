import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const DEFAULT_SETTING_ID = 'default';
export const DEFAULT_CLAN_INVITE_PREFIX = 'Tham gia clan:';
export const DEFAULT_SOCIAL_FOOTER_TEXT = '';

export interface ClanInviteSettingsDto {
  clanInviteUrl: string | null;
  clanInvitePrefix: string;
  socialFooterEnabled: boolean;
  socialFooterText: string;
  updatedAt: string | null;
}

export interface UpdateClanInviteSettingsInput {
  clan_invite_url?: string | null;
  clan_invite_prefix?: string;
  social_footer_enabled?: boolean;
  social_footer_text?: string;
}

export function appendSocialFooter(
  content: string,
  enabled: boolean,
  footerText: string,
  linkUrl?: string | null,
): string {
  const base = (content || '').trim();
  const footer = (footerText || '').trim();
  const link = (linkUrl || '').trim();
  if (!enabled || !footer) {
    return content;
  }

  const combinedFooter = link && !footer.includes(link) ? `${footer}\n${link}` : footer;
  if (base.includes(combinedFooter)) {
    return base;
  }
  return base ? `${base}\n\n${combinedFooter}` : combinedFooter;
}

export async function composeSocialContentWithFooter(
  prisma: PrismaService,
  rawContent: string,
  includeClanInvite = true,
): Promise<string> {
  if (!includeClanInvite) {
    return rawContent;
  }

  const findUnique = (prisma as unknown as { appSetting?: { findUnique?: unknown } }).appSetting
    ?.findUnique;
  if (typeof findUnique !== 'function') {
    return rawContent;
  }

  try {
    const setting = await prisma.appSetting.findUnique({
      where: { id: DEFAULT_SETTING_ID },
    });
    const link = (setting?.clanInviteUrl ?? '').trim();
    if (!link) {
      return rawContent;
    }
    const prefix = (setting?.clanInvitePrefix ?? DEFAULT_CLAN_INVITE_PREFIX).trim();
    const footerLine = prefix ? `${prefix} ${link}` : link;
    const base = (rawContent || '').trim();
    if (base.includes(link)) {
      return base;
    }
    return base ? `${base}\n\n${footerLine}` : footerLine;
  } catch {
    return rawContent;
  }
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
        clanInviteUrl: null,
        clanInvitePrefix: DEFAULT_CLAN_INVITE_PREFIX,
        socialFooterEnabled: true,
        socialFooterText: DEFAULT_SOCIAL_FOOTER_TEXT,
        updatedAt: null,
      };
    }

    return {
      clanInviteUrl: setting.clanInviteUrl,
      clanInvitePrefix: setting.clanInvitePrefix,
      socialFooterEnabled: setting.socialFooterEnabled,
      socialFooterText: setting.socialFooterText,
      updatedAt: setting.updatedAt.toISOString(),
    };
  }

  async updateClanInviteSettings(
    input: UpdateClanInviteSettingsInput,
  ): Promise<ClanInviteSettingsDto> {
    const updateData: {
      clanInviteUrl?: string | null;
      clanInvitePrefix?: string;
      socialFooterEnabled?: boolean;
      socialFooterText?: string;
    } = {};
    if (input.clan_invite_url !== undefined) {
      updateData.clanInviteUrl = input.clan_invite_url;
    }
    if (input.clan_invite_prefix !== undefined) {
      updateData.clanInvitePrefix = input.clan_invite_prefix;
    }
    if (input.social_footer_enabled !== undefined) {
      updateData.socialFooterEnabled = input.social_footer_enabled;
    }
    if (input.social_footer_text !== undefined) {
      updateData.socialFooterText = input.social_footer_text;
    }

    const saved = await this.prisma.appSetting.upsert({
      where: { id: DEFAULT_SETTING_ID },
      create: {
        id: DEFAULT_SETTING_ID,
        clanInviteUrl: input.clan_invite_url ?? null,
        clanInvitePrefix: input.clan_invite_prefix ?? DEFAULT_CLAN_INVITE_PREFIX,
        socialFooterEnabled: input.social_footer_enabled ?? true,
        socialFooterText: input.social_footer_text ?? DEFAULT_SOCIAL_FOOTER_TEXT,
      },
      update: updateData,
    });

    return {
      clanInviteUrl: saved.clanInviteUrl,
      clanInvitePrefix: saved.clanInvitePrefix,
      socialFooterEnabled: saved.socialFooterEnabled,
      socialFooterText: saved.socialFooterText,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }
}
