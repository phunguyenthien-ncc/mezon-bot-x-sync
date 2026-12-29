import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SocialAccount, SocialPlatform } from '@prisma/client';
import { describeError } from '../common/errors';
import { decryptToken, encryptToken } from '../common/token-crypto';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { MezonBotService } from '../mezon/mezon-bot.service';
import { PrismaService } from '../prisma/prisma.service';
import { FACEBOOK_GRAPH_BASE_URL } from './facebook.publisher';
import { redactAccessToken } from './threads.publisher';

export const THREADS_REFRESH_ENDPOINT = 'https://graph.threads.net/refresh_access_token';
export const FACEBOOK_REFRESH_ENDPOINT = `${FACEBOOK_GRAPH_BASE_URL}/oauth/access_token`;
export const TOKEN_REFRESH_WINDOW_DAYS = 30;
export const DEFAULT_THREADS_TOKEN_TTL_SECONDS = 60 * 24 * 60 * 60; // 60 days

const DAY_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20_000;

interface MetaOAuthTokenResponse {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  error?: {
    message?: string;
    code?: number;
  };
}

export interface TokenRefreshSummary {
  checked: number;
  refreshed: number;
  skipped: number;
  failed: number;
}

export interface TokenRefreshDeps {
  fetchImpl?: typeof fetch;
}

export function needsTokenRefresh(
  account: Pick<SocialAccount, 'tokenExpiresAt' | 'updatedAt'>,
  now: Date,
  windowDays = TOKEN_REFRESH_WINDOW_DAYS,
): boolean {
  const windowMs = windowDays * DAY_MS;

  if (account.tokenExpiresAt) {
    return account.tokenExpiresAt.getTime() <= now.getTime() + windowMs;
  }

  return account.updatedAt.getTime() <= now.getTime() - windowMs;
}

export const needsThreadsTokenRefresh = needsTokenRefresh;

@Injectable()
export class TokenRefreshCronService {
  private readonly logger = new Logger(TokenRefreshCronService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(APP_CONFIG) private readonly config?: AppConfig,
    @Optional() private readonly mezonBot?: MezonBotService,
  ) {}

  @Cron('0 8 * * *', { timeZone: 'Asia/Ho_Chi_Minh' })
  async handleCron(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.processExpiringTokens(new Date());
    } catch (error) {
      this.logger.error(`TokenRefreshCron execution failed: ${describeError(error)}`);
    } finally {
      this.running = false;
    }
  }

  async processExpiringTokens(
    now: Date = new Date(),
    deps?: TokenRefreshDeps,
  ): Promise<TokenRefreshSummary> {
    const summary: TokenRefreshSummary = {
      checked: 0,
      refreshed: 0,
      skipped: 0,
      failed: 0,
    };

    const accounts = await this.prisma.socialAccount.findMany({
      where: {
        isActive: true,
        platform: { in: [SocialPlatform.threads, SocialPlatform.facebook] },
      },
      orderBy: { createdAt: 'asc' },
    });

    for (const account of accounts) {
      summary.checked += 1;

      if (!needsTokenRefresh(account, now)) {
        summary.skipped += 1;
        continue;
      }

      if (account.platform === SocialPlatform.facebook && !this.config?.metaApp) {
        this.logger.warn(
          `Skipping Facebook/Meta token refresh for ${account.accountName} (${account.externalId}): META_APP_ID / META_APP_SECRET not configured`,
        );
        summary.skipped += 1;
        continue;
      }

      try {
        await this.refreshAccount(account, now, deps);
        summary.refreshed += 1;
      } catch {
        summary.failed += 1;
      }
    }

    return summary;
  }

  async refreshAccountById(
    accountId: string,
    now: Date = new Date(),
    deps?: TokenRefreshDeps,
  ): Promise<{ id: string; accountName: string; platform: SocialPlatform; tokenExpiresAt: Date }> {
    const account = await this.prisma.socialAccount.findUnique({ where: { id: accountId } });
    if (!account) {
      throw new NotFoundException(`Không tìm thấy social account ${accountId}`);
    }
    if (
      account.platform !== SocialPlatform.threads &&
      account.platform !== SocialPlatform.facebook
    ) {
      throw new BadRequestException(`Nền tảng ${account.platform} không hỗ trợ refresh token.`);
    }
    if (account.platform === SocialPlatform.facebook && !this.config?.metaApp) {
      throw new BadRequestException(
        'Chưa cấu hình META_APP_ID và META_APP_SECRET trong backend/.env để làm mới token Facebook/Meta.',
      );
    }

    const updated = await this.refreshAccount(account, now, deps);
    return {
      id: updated.id,
      accountName: updated.accountName,
      platform: updated.platform,
      tokenExpiresAt: updated.tokenExpiresAt!,
    };
  }

  private async refreshAccount(
    account: SocialAccount,
    now: Date,
    deps?: TokenRefreshDeps,
  ): Promise<SocialAccount> {
    if (account.platform === SocialPlatform.facebook) {
      return this.refreshFacebookAccount(account, now, deps);
    }
    return this.refreshThreadsAccount(account, now, deps);
  }

  private async saveRefreshedToken(
    account: SocialAccount,
    newPlainToken: string,
    expiresIn: number | undefined,
    now: Date,
  ): Promise<SocialAccount> {
    const expiresInSec =
      typeof expiresIn === 'number' && expiresIn > 0
        ? expiresIn
        : DEFAULT_THREADS_TOKEN_TTL_SECONDS;
    const nextExpiresAt = new Date(now.getTime() + expiresInSec * 1000);
    const encryptedNewToken = encryptToken(newPlainToken, this.config?.tokenEncryptionKey);

    const updated = await this.prisma.socialAccount.update({
      where: { id: account.id },
      data: {
        accessToken: encryptedNewToken,
        tokenExpiresAt: nextExpiresAt,
      },
    });

    this.logger.log(
      `Refreshed ${account.platform} token for account ${account.accountName} (${account.externalId}); new expiry: ${nextExpiresAt.toISOString()}`,
    );
    return updated;
  }

  private async refreshFacebookAccount(
    account: SocialAccount,
    now: Date,
    deps?: TokenRefreshDeps,
  ): Promise<SocialAccount> {
    const metaApp = this.config?.metaApp;
    if (!metaApp) {
      throw new BadRequestException(
        'Chưa cấu hình META_APP_ID và META_APP_SECRET để làm mới token Facebook/Meta.',
      );
    }

    const fetchImpl = deps?.fetchImpl ?? fetch;
    const plainToken = decryptToken(account.accessToken, this.config?.tokenEncryptionKey).trim();
    if (!plainToken) {
      const msg = 'Token hiện tại trống, không thể refresh.';
      await this.notifyFailure(account, msg);
      throw new Error(msg);
    }

    const exchangeUrl =
      `${FACEBOOK_REFRESH_ENDPOINT}?grant_type=fb_exchange_token` +
      `&client_id=${encodeURIComponent(metaApp.appId)}` +
      `&client_secret=${encodeURIComponent(metaApp.appSecret)}` +
      `&fb_exchange_token=${encodeURIComponent(plainToken)}`;

    try {
      const response = await fetchImpl(exchangeUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const payload = (await response.json().catch(() => ({}))) as MetaOAuthTokenResponse;
      if (!response.ok || payload.error || !payload.access_token?.trim()) {
        const rawErr = payload.error?.message || `HTTP ${response.status}`;
        throw new Error(`Meta fb_exchange_token lỗi (${response.status}): ${rawErr}`);
      }

      let newPlainToken = payload.access_token.trim();

      // If the exchanged token is a User token and externalId is a Page ID, resolve the Page token best-effort.
      if (account.externalId?.trim()) {
        try {
          const pageTokenUrl =
            `${FACEBOOK_GRAPH_BASE_URL}/${encodeURIComponent(account.externalId.trim())}` +
            `?fields=access_token&access_token=${encodeURIComponent(newPlainToken)}`;
          const pageResp = await fetchImpl(pageTokenUrl, {
            method: 'GET',
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
          if (pageResp.ok) {
            const pagePayload = (await pageResp.json().catch(() => ({}))) as {
              access_token?: string;
            };
            if (pagePayload.access_token?.trim()) {
              newPlainToken = pagePayload.access_token.trim();
            }
          }
        } catch {
          // Keep the exchanged token if Page token lookup is not applicable
        }
      }

      return await this.saveRefreshedToken(account, newPlainToken, payload.expires_in, now);
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : describeError(error);
      const safeErrorMessage = redactAccessToken(
        redactAccessToken(rawMessage, plainToken),
        metaApp.appSecret,
      );

      this.logger.error(
        `Failed to refresh Facebook/Meta token for ${account.accountName} (${account.externalId}): ${safeErrorMessage}`,
      );

      await this.notifyFailure(account, safeErrorMessage);
      throw new Error(safeErrorMessage);
    }
  }

  private async refreshThreadsAccount(
    account: SocialAccount,
    now: Date,
    deps?: TokenRefreshDeps,
  ): Promise<SocialAccount> {
    const fetchImpl = deps?.fetchImpl ?? fetch;
    const plainToken = decryptToken(account.accessToken, this.config?.tokenEncryptionKey).trim();

    if (!plainToken) {
      const msg = 'Token hiện tại trống, không thể refresh.';
      await this.notifyFailure(account, msg);
      throw new Error(msg);
    }

    const endpoint =
      `${THREADS_REFRESH_ENDPOINT}?grant_type=th_refresh_token` +
      `&access_token=${encodeURIComponent(plainToken)}`;

    try {
      const response = await fetchImpl(endpoint, {
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const payload = (await response.json().catch(() => ({}))) as MetaOAuthTokenResponse;

      if (!response.ok || payload.error || !payload.access_token?.trim()) {
        const rawErr = payload.error?.message || `HTTP ${response.status}`;
        throw new Error(`Threads refresh_access_token lỗi (${response.status}): ${rawErr}`);
      }

      return await this.saveRefreshedToken(
        account,
        payload.access_token.trim(),
        payload.expires_in,
        now,
      );
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : describeError(error);
      const safeErrorMessage = redactAccessToken(rawMessage, plainToken);

      this.logger.error(
        `Failed to refresh Threads token for ${account.accountName} (${account.externalId}): ${safeErrorMessage}`,
      );

      await this.notifyFailure(account, safeErrorMessage);
      throw new Error(safeErrorMessage);
    }
  }

  private async notifyFailure(account: SocialAccount, safeErrorMessage: string): Promise<void> {
    if (!this.mezonBot) return;

    let targetMezonUserIds: string[] = [];
    try {
      const contacts = await this.prisma.mezonContact.findMany({
        take: 5,
        select: { mezonUserId: true },
      });
      targetMezonUserIds = contacts.map((c) => c.mezonUserId);
    } catch {
      targetMezonUserIds = [];
    }

    await this.mezonBot.sendTokenRefreshAlert({
      platform: account.platform,
      accountName: account.accountName,
      externalId: account.externalId,
      tokenExpiresAt: account.tokenExpiresAt,
      errorMessage: safeErrorMessage,
      targetMezonUserIds,
    });
  }
}
