import { AlarmsCronService } from '../src/alarms/alarms-cron.service';
import type { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('AlarmsCronService', () => {
  it('triggers matching repeating alarm once per minute and skips same-minute re-run (DD-03)', async () => {
    // 2026-12-23T09:30:00+07:00 is Wednesday (dayOfWeek = 3)
    const now = new Date('2026-12-23T02:30:10.000Z');
    const alarmRecord = {
      id: 'alarm-1',
      postId: 'post-1',
      targetMezonUserId: 'user-1',
      alarmTime: '09:30',
      scheduledDate: null,
      repeatDays: [3],
      timezone: 'Asia/Ho_Chi_Minh',
      isEnabled: true,
      lastTriggeredAt: null as Date | null,
      post: {
        id: 'post-1',
        mezonChannelId: 'channel-1',
        authorMezonId: 'user-1',
        authorName: 'Phu',
        rawContent: 'Bài viết test',
        finalContent: 'Bài viết test',
      },
    };

    const prisma = {
      postAlarm: {
        findMany: jest.fn().mockResolvedValue([alarmRecord]),
        update: jest.fn().mockImplementation(async ({ data }) => {
          alarmRecord.lastTriggeredAt = data.lastTriggeredAt;
          return alarmRecord;
        }),
      },
    } as unknown as PrismaService;

    const mezonBot = {
      sendAlarmReminder: jest.fn().mockResolvedValue(true),
    } as unknown as MezonBotService;

    const cron = new AlarmsCronService(prisma, mezonBot);

    const firstCount = await cron.processDueAlarms(now);
    expect(firstCount).toBe(1);
    expect(mezonBot.sendAlarmReminder).toHaveBeenCalledTimes(1);

    // Same minute 20s later -> must not trigger again
    const secondCount = await cron.processDueAlarms(new Date('2026-12-23T02:30:30.000Z'));
    expect(secondCount).toBe(0);
    expect(mezonBot.sendAlarmReminder).toHaveBeenCalledTimes(1);
  });

  it('triggers one-time scheduled_date alarm and disables it after firing', async () => {
    const now = new Date('2026-12-23T02:30:00.000Z'); // 09:30 Asia/Ho_Chi_Minh
    const alarmRecord = {
      id: 'alarm-2',
      postId: 'post-2',
      targetMezonUserId: 'user-2',
      alarmTime: '09:30',
      scheduledDate: new Date('2026-12-23T00:00:00.000Z'),
      repeatDays: [],
      timezone: 'Asia/Ho_Chi_Minh',
      isEnabled: true,
      lastTriggeredAt: null,
      post: {
        id: 'post-2',
        mezonChannelId: 'channel-1',
        authorMezonId: 'user-2',
        authorName: 'An',
        rawContent: 'One time post',
        finalContent: 'One time post',
      },
    };

    const updateMock = jest.fn().mockResolvedValue(alarmRecord);
    const prisma = {
      postAlarm: {
        findMany: jest.fn().mockResolvedValue([alarmRecord]),
        update: updateMock,
      },
    } as unknown as PrismaService;

    const mezonBot = {
      sendAlarmReminder: jest.fn().mockResolvedValue(true),
    } as unknown as MezonBotService;

    const cron = new AlarmsCronService(prisma, mezonBot);
    const count = await cron.processDueAlarms(now);

    expect(count).toBe(1);
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'alarm-2' },
      data: expect.objectContaining({
        isEnabled: false,
      }),
    });
  });
});
