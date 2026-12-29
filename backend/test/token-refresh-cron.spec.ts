import { SocialPlatform } from '@prisma/client';
import { decryptToken, encryptToken } from '../src/common/token-crypto';
import type { AppConfig } from '../src/config/app-config';
import type { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import {
  FACEBOOK_REFRESH_ENDPOINT,
  needsThreadsTokenRefresh,
  THREADS_REFRESH_ENDPOINT,
  TokenRefreshCronService,
} from '../src/publications/token-refresh-cron.service';

function mockJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('TokenRefreshCronService (TH-02)', () => {
  const now = new Date('2026-12-28T01:00:00.000Z');
  const encryptionKey = 'my-super-secret-encryption-key-32b';
  const mockConfig = { tokenEncryptionKey: encryptionKey } as AppConfig;

  describe('needsThreadsTokenRefresh()', () => {
    it('returns false when tokenExpiresAt is more than 30 days away', () => {
      const future45Days = new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000);
      expect(needsThreadsTokenRefresh({ tokenExpiresAt: future45Days, updatedAt: now }, now)).toBe(
        false,
      );
    });

    it('returns true when tokenExpiresAt is within 30 days or already expired', () => {
      const future20Days = new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000);
      expect(needsThreadsTokenRefresh({ tokenExpiresAt: future20Days, updatedAt: now }, now)).toBe(
        true,
      );
    });

    it('returns true when tokenExpiresAt is null and updatedAt is >= 30 days old', () => {
      const past31Days = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);
      expect(needsThreadsTokenRefresh({ tokenExpiresAt: null, updatedAt: past31Days }, now)).toBe(
        true,
      );
    });
  });

  describe('processExpiringTokens()', () => {
    it('refreshes expiring Threads token, encrypts new token in DB, and skips fresh accounts', async () => {
      const oldPlainToken = 'THAA_OLD_LONG_LIVED_TOKEN';
      const newPlainToken = 'THAA_NEW_LONG_LIVED_TOKEN';
      const encryptedOld = encryptToken(oldPlainToken, encryptionKey);

      const expiringAccount = {
        id: 'acc-expiring',
        platform: SocialPlatform.threads,
        accountName: '@luc.jd04',
        externalId: '30064053869897733',
        accessToken: encryptedOld,
        tokenExpiresAt: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      const freshAccount = {
        id: 'acc-fresh',
        platform: SocialPlatform.threads,
        accountName: '@fresh.user',
        externalId: '9999999999',
        accessToken: encryptedOld,
        tokenExpiresAt: new Date(now.getTime() + 50 * 24 * 60 * 60 * 1000),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      const fetchMock = jest.fn(async (url: RequestInfo | URL) => {
        const urlStr = String(url);
        expect(urlStr).toContain(THREADS_REFRESH_ENDPOINT);
        expect(urlStr).toContain('grant_type=th_refresh_token');
        expect(urlStr).toContain(`access_token=${encodeURIComponent(oldPlainToken)}`);
        return mockJsonResponse({
          access_token: newPlainToken,
          token_type: 'bearer',
          expires_in: 5184000, // 60 days
        });
      }) as unknown as typeof fetch;

      const updateMock = jest.fn().mockImplementation(async ({ data }) => ({
        ...expiringAccount,
        ...data,
      }));

      const prisma = {
        socialAccount: {
          findMany: jest.fn().mockResolvedValue([expiringAccount, freshAccount]),
          update: updateMock,
        },
        mezonContact: { findMany: jest.fn().mockResolvedValue([]) },
      } as unknown as PrismaService;

      const mezonBot = {
        sendTokenRefreshAlert: jest.fn().mockResolvedValue(true),
      } as unknown as MezonBotService;

      const cron = new TokenRefreshCronService(prisma, mockConfig, mezonBot);
      const summary = await cron.processExpiringTokens(now, { fetchImpl: fetchMock });

      expect(summary).toEqual({ checked: 2, refreshed: 1, skipped: 1, failed: 0 });
      expect(updateMock).toHaveBeenCalledTimes(1);

      const savedData = updateMock.mock.calls[0][0].data;
      expect(savedData.accessToken).not.toBe(newPlainToken); // Encrypted at rest
      expect(decryptToken(savedData.accessToken, encryptionKey)).toBe(newPlainToken);
      expect(savedData.tokenExpiresAt).toEqual(new Date(now.getTime() + 5184000 * 1000));
      expect(mezonBot.sendTokenRefreshAlert).not.toHaveBeenCalled();
    });

    it('sends Mezon alert with redacted token when refresh fails and does not corrupt DB', async () => {
      const secretOldToken = 'THAA_SECRET_EXPIRED_TOKEN_123';
      const expiringAccount = {
        id: 'acc-fail',
        platform: SocialPlatform.threads,
        accountName: '@luc.jd04',
        externalId: '30064053869897733',
        accessToken: secretOldToken,
        tokenExpiresAt: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      const fetchMock = jest.fn(async () =>
        mockJsonResponse(
          { error: { message: `Token ${secretOldToken} has expired`, code: 190 } },
          400,
        ),
      ) as unknown as typeof fetch;

      const prisma = {
        socialAccount: {
          findMany: jest.fn().mockResolvedValue([expiringAccount]),
          update: jest.fn(),
        },
        mezonContact: {
          findMany: jest.fn().mockResolvedValue([{ mezonUserId: '2047322001495822336' }]),
        },
      } as unknown as PrismaService;

      const mezonBot = {
        sendTokenRefreshAlert: jest.fn().mockResolvedValue(true),
      } as unknown as MezonBotService;

      const cron = new TokenRefreshCronService(prisma, undefined, mezonBot);
      const summary = await cron.processExpiringTokens(now, { fetchImpl: fetchMock });

      expect(summary).toEqual({ checked: 1, refreshed: 0, skipped: 0, failed: 1 });
      expect(prisma.socialAccount.update).not.toHaveBeenCalled();
      expect(mezonBot.sendTokenRefreshAlert).toHaveBeenCalledTimes(1);

      const alertPayload = (mezonBot.sendTokenRefreshAlert as jest.Mock).mock.calls[0][0];
      expect(alertPayload.accountName).toBe('@luc.jd04');
      expect(alertPayload.errorMessage).not.toContain(secretOldToken);
      expect(alertPayload.errorMessage).toContain('[REDACTED]');
      expect(alertPayload.targetMezonUserIds).toEqual(['2047322001495822336']);
    });

    it('refreshes expiring Facebook/Meta Business token via fb_exchange_token and resolves Page token', async () => {
      const oldPlainToken = 'EAAB_OLD_USER_OR_PAGE_TOKEN';
      const newUserToken = 'EAAB_NEW_LONG_LIVED_USER_TOKEN';
      const newPageToken = 'EAAB_NEW_PAGE_TOKEN';
      const encryptedOld = encryptToken(oldPlainToken, encryptionKey);

      const fbAccount = {
        id: 'acc-fb-1',
        platform: SocialPlatform.facebook,
        accountName: 'NCC Official Page',
        externalId: '1516809764850528',
        accessToken: encryptedOld,
        tokenExpiresAt: new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      const fetchMock = jest.fn(async (url: RequestInfo | URL) => {
        const urlStr = String(url);
        if (urlStr.startsWith(FACEBOOK_REFRESH_ENDPOINT)) {
          expect(urlStr).toContain('grant_type=fb_exchange_token');
          expect(urlStr).toContain('client_id=meta-app-123');
          expect(urlStr).toContain('client_secret=meta-secret-xyz');
          expect(urlStr).toContain(`fb_exchange_token=${encodeURIComponent(oldPlainToken)}`);
          return mockJsonResponse({
            access_token: newUserToken,
            token_type: 'bearer',
            expires_in: 5184000,
          });
        }
        if (urlStr.includes('/1516809764850528?fields=access_token')) {
          return mockJsonResponse({ access_token: newPageToken, id: '1516809764850528' });
        }
        throw new Error(`Unexpected URL: ${urlStr}`);
      }) as unknown as typeof fetch;

      const updateMock = jest.fn().mockImplementation(async ({ data }) => ({
        ...fbAccount,
        ...data,
      }));

      const prisma = {
        socialAccount: {
          findMany: jest.fn().mockResolvedValue([fbAccount]),
          update: updateMock,
        },
        mezonContact: { findMany: jest.fn().mockResolvedValue([]) },
      } as unknown as PrismaService;

      const mezonBot = {
        sendTokenRefreshAlert: jest.fn().mockResolvedValue(true),
      } as unknown as MezonBotService;

      const configWithMeta = {
        tokenEncryptionKey: encryptionKey,
        metaApp: { appId: 'meta-app-123', appSecret: 'meta-secret-xyz' },
      } as AppConfig;

      const cron = new TokenRefreshCronService(prisma, configWithMeta, mezonBot);
      const summary = await cron.processExpiringTokens(now, { fetchImpl: fetchMock });

      expect(summary).toEqual({ checked: 1, refreshed: 1, skipped: 0, failed: 0 });
      expect(updateMock).toHaveBeenCalledTimes(1);
      const savedData = updateMock.mock.calls[0][0].data;
      expect(decryptToken(savedData.accessToken, encryptionKey)).toBe(newPageToken);
      expect(savedData.tokenExpiresAt).toEqual(new Date(now.getTime() + 5184000 * 1000));
    });

    it('skips Facebook/Meta refresh in cron when META_APP_ID / META_APP_SECRET are missing', async () => {
      const fbAccount = {
        id: 'acc-fb-no-app',
        platform: SocialPlatform.facebook,
        accountName: 'NCC Official Page',
        externalId: '1516809764850528',
        accessToken: 'EAAB_TOKEN',
        tokenExpiresAt: new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      const prisma = {
        socialAccount: {
          findMany: jest.fn().mockResolvedValue([fbAccount]),
          update: jest.fn(),
        },
        mezonContact: { findMany: jest.fn().mockResolvedValue([]) },
      } as unknown as PrismaService;

      const cron = new TokenRefreshCronService(prisma, mockConfig);
      const summary = await cron.processExpiringTokens(now);

      expect(summary).toEqual({ checked: 1, refreshed: 0, skipped: 1, failed: 0 });
      expect(prisma.socialAccount.update).not.toHaveBeenCalled();
    });

    it('redacts both token and META_APP_SECRET when Facebook/Meta refresh fails', async () => {
      const secretToken = 'EAAB_SECRET_FB_TOKEN';
      const secretAppSecret = 'meta-super-secret-xyz';
      const fbAccount = {
        id: 'acc-fb-fail',
        platform: SocialPlatform.facebook,
        accountName: 'NCC Official Page',
        externalId: '1516809764850528',
        accessToken: secretToken,
        tokenExpiresAt: new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      const fetchMock = jest.fn(async () =>
        mockJsonResponse(
          { error: { message: `Bad secret ${secretAppSecret} for ${secretToken}`, code: 190 } },
          400,
        ),
      ) as unknown as typeof fetch;

      const prisma = {
        socialAccount: {
          findMany: jest.fn().mockResolvedValue([fbAccount]),
          findUnique: jest.fn().mockResolvedValue(fbAccount),
          update: jest.fn(),
        },
        mezonContact: {
          findMany: jest.fn().mockResolvedValue([{ mezonUserId: '2047322001495822336' }]),
        },
      } as unknown as PrismaService;

      const mezonBot = {
        sendTokenRefreshAlert: jest.fn().mockResolvedValue(true),
      } as unknown as MezonBotService;

      const configWithMeta = {
        metaApp: { appId: 'meta-app-123', appSecret: secretAppSecret },
      } as AppConfig;

      const cron = new TokenRefreshCronService(prisma, configWithMeta, mezonBot);
      const summary = await cron.processExpiringTokens(now, { fetchImpl: fetchMock });

      expect(summary).toEqual({ checked: 1, refreshed: 0, skipped: 0, failed: 1 });
      const alertPayload = (mezonBot.sendTokenRefreshAlert as jest.Mock).mock.calls[0][0];
      expect(alertPayload.errorMessage).not.toContain(secretToken);
      expect(alertPayload.errorMessage).not.toContain(secretAppSecret);
      expect(alertPayload.errorMessage).toContain('[REDACTED]');

      // Also verify refreshAccountById rejects cleanly when META_APP_* is missing
      const cronNoMeta = new TokenRefreshCronService(prisma, mockConfig, mezonBot);
      await expect(cronNoMeta.refreshAccountById('acc-fb-fail', now)).rejects.toThrow(
        'META_APP_ID',
      );
    });
  });
});
