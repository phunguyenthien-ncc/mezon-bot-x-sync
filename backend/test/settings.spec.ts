import { BadRequestException } from '@nestjs/common';
import { SettingsController } from '../src/settings/settings.controller';
import {
  appendSocialFooter,
  DEFAULT_CLAN_INVITE_PREFIX,
  DEFAULT_SETTING_ID,
  DEFAULT_SOCIAL_FOOTER_TEXT,
  SettingsService,
} from '../src/settings/settings.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('SettingsService & SettingsController (Clan Invite)', () => {
  it('returns default clan invite settings when no record exists yet', async () => {
    const prisma = {
      appSetting: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const service = new SettingsService(prisma);
    const result = await service.getClanInviteSettings();

    expect(result).toEqual({
      clanInviteUrl: null,
      clanInvitePrefix: DEFAULT_CLAN_INVITE_PREFIX,
      socialFooterEnabled: true,
      socialFooterText: DEFAULT_SOCIAL_FOOTER_TEXT,
      updatedAt: null,
    });
  });

  it('upserts clan invite url and prefix into app_settings', async () => {
    const now = new Date('2026-12-25T03:30:00.000Z');
    const upsert = jest.fn().mockResolvedValue({
      id: DEFAULT_SETTING_ID,
      clanInviteUrl: 'https://mezon.ai/invite/clan-abc',
      clanInvitePrefix: 'Join our clan:',
      socialFooterEnabled: true,
      socialFooterText: DEFAULT_SOCIAL_FOOTER_TEXT,
      updatedAt: now,
    });
    const prisma = {
      appSetting: { upsert },
    } as unknown as PrismaService;

    const service = new SettingsService(prisma);
    const result = await service.updateClanInviteSettings({
      clan_invite_url: 'https://mezon.ai/invite/clan-abc',
      clan_invite_prefix: 'Join our clan:',
    });

    expect(upsert).toHaveBeenCalledWith({
      where: { id: DEFAULT_SETTING_ID },
      create: {
        id: DEFAULT_SETTING_ID,
        clanInviteUrl: 'https://mezon.ai/invite/clan-abc',
        clanInvitePrefix: 'Join our clan:',
        socialFooterEnabled: true,
        socialFooterText: DEFAULT_SOCIAL_FOOTER_TEXT,
      },
      update: {
        clanInviteUrl: 'https://mezon.ai/invite/clan-abc',
        clanInvitePrefix: 'Join our clan:',
      },
    });
    expect(result).toEqual({
      clanInviteUrl: 'https://mezon.ai/invite/clan-abc',
      clanInvitePrefix: 'Join our clan:',
      socialFooterEnabled: true,
      socialFooterText: DEFAULT_SOCIAL_FOOTER_TEXT,
      updatedAt: now.toISOString(),
    });
  });

  it('validates and normalizes PATCH /api/settings/clan-invite payloads', async () => {
    const service = {
      getClanInviteSettings: jest.fn(),
      updateClanInviteSettings: jest.fn().mockResolvedValue({
        clanInviteUrl: null,
        clanInvitePrefix: 'Tham gia ngay:',
        updatedAt: '2026-12-25T03:30:00.000Z',
      }),
    };
    const controller = new SettingsController(service as unknown as SettingsService);

    await controller.updateClanInvite({
      clan_invite_url: '   ',
      clan_invite_prefix: '  Tham gia ngay:  ',
    });

    expect(service.updateClanInviteSettings).toHaveBeenCalledWith({
      clan_invite_url: null,
      clan_invite_prefix: 'Tham gia ngay:',
    });

    await expect(controller.updateClanInvite({})).rejects.toThrow(BadRequestException);
    await expect(
      controller.updateClanInvite({ clan_invite_url: 'javascript:alert(1)' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.updateClanInvite({ clan_invite_prefix: 'a'.repeat(301) }),
    ).rejects.toThrow(BadRequestException);
  });

  it('appends custom Facebook/Threads footer and joins invite link when enabled without duplicating', () => {
    const footerText = 'Tham gia cộng đồng:';
    const inviteLink = 'https://example.com/invite';
    const withFooter = appendSocialFooter('Bài review quán ngon!', true, footerText, inviteLink);
    expect(withFooter).toBe(`Bài review quán ngon!\n\n${footerText}\n${inviteLink}`);
    expect(appendSocialFooter(withFooter, true, footerText, inviteLink)).toBe(withFooter);
    expect(appendSocialFooter('Bài review quán ngon!', false, footerText, inviteLink)).toBe(
      'Bài review quán ngon!',
    );
  });
});
