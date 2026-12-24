import { AlarmsCronService } from '../src/alarms/alarms-cron.service';
import type { AppConfig } from '../src/config/app-config';
import { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PostsService } from '../src/posts/posts.service';
import type { PrismaService } from '../src/prisma/prisma.service';

const baseConfig: AppConfig = {
  port: 3001,
  appPublicUrl: 'http://localhost:5173',
  corsOrigin: 'http://localhost:5173',
  timezone: 'Asia/Ho_Chi_Minh',
  databaseUrl: 'postgresql://postgres:postgres@localhost:5432/mezon_x_sync?schema=public',
  mezon: {
    botId: '999999999999999999',
    token: 'test-token',
    host: 'gw.mezon.ai',
    port: '443',
    listenChannelIds: ['channel-1'],
    commandPrefix: '!post',
  },
  llm: null,
};

function createMezonBotWithMockChannel() {
  const send = jest.fn().mockResolvedValue(undefined);
  const fetch = jest.fn().mockResolvedValue({ send });

  const bot = new MezonBotService(baseConfig, {} as PostsService);
  Object.assign(bot, {
    isConnected: true,
    client: { channels: { fetch } },
  });

  return { bot, fetch, send };
}

describe('MX-22: Alarm QA (one-time, repeat days, 1 trigger/min, user mention)', () => {
  it('fires one-time alarm across UTC/VN midnight boundary, disables it, and tags exact target user', async () => {
    const { bot, fetch, send } = createMezonBotWithMockChannel();

    // 2026-12-24 00:15 Asia/Ho_Chi_Minh == 2026-12-23T17:15:00.000Z
    const alarmRecord = {
      id: 'alarm-once-1',
      postId: 'post-uuid-once',
      targetMezonUserId: 'user-target-99',
      alarmTime: '00:15',
      scheduledDate: new Date('2026-12-24T00:00:00.000Z'),
      repeatDays: [],
      timezone: 'Asia/Ho_Chi_Minh',
      isEnabled: true,
      lastTriggeredAt: null as Date | null,
      post: {
        id: 'post-uuid-once',
        mezonChannelId: 'channel-qa-1',
        authorMezonId: 'user-author-1',
        authorName: 'Luc',
        rawContent: 'Nhắc đăng bài nửa đêm VN',
        finalContent: 'Nhắc đăng bài nửa đêm VN',
      },
    };

    const prisma = {
      postAlarm: {
        findMany: jest.fn().mockImplementation(async () =>
          alarmRecord.isEnabled ? [alarmRecord] : [],
        ),
        update: jest.fn().mockImplementation(async ({ data }) => {
          if (data.lastTriggeredAt !== undefined) {
            alarmRecord.lastTriggeredAt = data.lastTriggeredAt;
          }
          if (data.isEnabled !== undefined) {
            alarmRecord.isEnabled = data.isEnabled;
          }
          return alarmRecord;
        }),
      },
    } as unknown as PrismaService;

    const cron = new AlarmsCronService(prisma, bot);

    // Wrong date (2026-12-23 00:15 VN) -> must NOT fire
    expect(await cron.processDueAlarms(new Date('2026-12-22T17:15:00.000Z'))).toBe(0);
    expect(send).not.toHaveBeenCalled();

    // Exact date & time (2026-12-24 00:15 VN) -> fires once and auto-disables
    expect(await cron.processDueAlarms(new Date('2026-12-23T17:15:05.000Z'))).toBe(1);
    expect(alarmRecord.isEnabled).toBe(false);
    expect(fetch).toHaveBeenCalledWith('channel-qa-1');
    expect(send).toHaveBeenCalledTimes(1);

    const [content, mentions] = send.mock.calls[0] as [
      { t: string },
      Array<{ user_id: string; s: number; e: number }>,
    ];
    expect(content.t).toContain('http://localhost:5173/posts/post-uuid-once');
    expect(mentions).toHaveLength(1);
    expect(mentions[0].user_id).toBe('user-target-99');
    expect(content.t.slice(mentions[0].s, mentions[0].e)).toBe('@user-target-99');

    // Subsequent tick -> disabled, never fires again
    expect(await cron.processDueAlarms(new Date('2026-12-23T17:15:30.000Z'))).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('fires repeating alarm only on configured weekdays (Mon/Wed/Sun) and stays enabled', async () => {
    const { bot, send } = createMezonBotWithMockChannel();

    // Repeat on Monday (1), Wednesday (3), Sunday (0) at 20:00 Asia/Ho_Chi_Minh
    const alarmRecord = {
      id: 'alarm-repeat-1',
      postId: 'post-uuid-repeat',
      targetMezonUserId: 'user-author-luc',
      alarmTime: '20:00',
      scheduledDate: null,
      repeatDays: [0, 1, 3],
      timezone: 'Asia/Ho_Chi_Minh',
      isEnabled: true,
      lastTriggeredAt: null as Date | null,
      post: {
        id: 'post-uuid-repeat',
        mezonChannelId: 'channel-qa-2',
        authorMezonId: 'user-author-luc',
        authorName: 'Luc Huynh',
        rawContent: 'Bài đăng định kỳ tuần',
        finalContent: 'Bài đăng định kỳ tuần',
      },
    };

    const prisma = {
      postAlarm: {
        findMany: jest.fn().mockResolvedValue([alarmRecord]),
        update: jest.fn().mockImplementation(async ({ data }) => {
          if (data.lastTriggeredAt !== undefined) {
            alarmRecord.lastTriggeredAt = data.lastTriggeredAt;
          }
          if (data.isEnabled !== undefined) {
            alarmRecord.isEnabled = data.isEnabled;
          }
          return alarmRecord;
        }),
      },
    } as unknown as PrismaService;

    const cron = new AlarmsCronService(prisma, bot);

    // 2026-12-22 is Tuesday (dayOfWeek = 2), 20:00 VN = 13:00Z -> must NOT fire
    expect(await cron.processDueAlarms(new Date('2026-12-22T13:00:00.000Z'))).toBe(0);

    // 2026-12-23 is Wednesday (dayOfWeek = 3), 20:00 VN = 13:00Z -> fires once
    expect(await cron.processDueAlarms(new Date('2026-12-23T13:00:01.000Z'))).toBe(1);
    expect(alarmRecord.isEnabled).toBe(true);

    // Multiple ticks in the exact same minute -> must NOT fire again (DD-03)
    expect(await cron.processDueAlarms(new Date('2026-12-23T13:00:25.000Z'))).toBe(0);
    expect(await cron.processDueAlarms(new Date('2026-12-23T13:00:59.000Z'))).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);

    // Verify mention targets authorName when targetMezonUserId === authorMezonId
    const [wedContent, wedMentions] = send.mock.calls[0] as [
      { t: string },
      Array<{ user_id: string; s: number; e: number }>,
    ];
    expect(wedMentions[0].user_id).toBe('user-author-luc');
    expect(wedContent.t.slice(wedMentions[0].s, wedMentions[0].e)).toBe('@Luc Huynh');
    expect(wedContent.t).toContain('/posts/post-uuid-repeat');

    // 2026-12-27 is Sunday (dayOfWeek = 0), 20:00 VN = 13:00Z -> fires again
    expect(await cron.processDueAlarms(new Date('2026-12-27T13:00:00.000Z'))).toBe(1);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
