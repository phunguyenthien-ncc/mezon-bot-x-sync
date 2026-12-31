import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PostStatus } from '@prisma/client';
import { describeError } from '../common/errors';
import { getZonedNow, isSameMinuteInTimezone } from '../common/timezone';
import { MezonBotService } from '../mezon/mezon-bot.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AlarmsCronService {
  private readonly logger = new Logger(AlarmsCronService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mezonBot: MezonBotService,
  ) {}

  @Cron('* * * * *')
  async handleCron(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date();
      await this.processDueAlarms(now);
      await this.processDueFixedAlarms(now);
    } catch (error) {
      this.logger.error(`AlarmsCron execution failed: ${describeError(error)}`);
    } finally {
      this.running = false;
    }
  }

  async processDueAlarms(now: Date): Promise<number> {
    const alarms = await this.prisma.postAlarm.findMany({
      where: {
        isEnabled: true,
        post: {
          status: {
            notIn: [PostStatus.posted, PostStatus.ignored],
          },
        },
      },
      include: {
        post: true,
      },
    });

    let triggeredCount = 0;

    for (const alarm of alarms) {
      const tz = alarm.timezone || 'Asia/Ho_Chi_Minh';
      const zoned = getZonedNow(now, tz);

      if (alarm.alarmTime !== zoned.hhmm) {
        continue;
      }

      const repeatDays = Array.isArray(alarm.repeatDays)
        ? alarm.repeatDays.filter((d): d is number => typeof d === 'number')
        : [];

      if (!this.matchesSchedule(repeatDays, alarm.scheduledDate, zoned.dateStr, zoned.dayOfWeek)) {
        continue;
      }

      // DD-03: prevent duplicate trigger within the same minute
      if (alarm.lastTriggeredAt && isSameMinuteInTimezone(alarm.lastTriggeredAt, now, tz)) {
        continue;
      }

      // Claim trigger timestamp before sending so concurrent/next tick never double-fires
      const isOneTime = repeatDays.length === 0 && alarm.scheduledDate !== null;
      await this.prisma.postAlarm.update({
        where: { id: alarm.id },
        data: {
          lastTriggeredAt: now,
          ...(isOneTime ? { isEnabled: false } : {}),
        },
      });

      const contact = await this.prisma.mezonContact
        ?.findFirst({
          where: { mezonUserId: alarm.targetMezonUserId },
          select: { username: true },
        })
        .catch(() => null);

      const sent = await this.mezonBot.sendAlarmReminder({
        channelId: alarm.post.mezonChannelId,
        targetMezonUserId: alarm.targetMezonUserId,
        targetDisplayName:
          contact?.username ||
          (alarm.targetMezonUserId === alarm.post.authorMezonId
            ? alarm.post.authorName
            : alarm.targetMezonUserId),
        postId: alarm.post.id,
        previewText: alarm.post.finalContent || alarm.post.rawContent,
      });

      if (sent) {
        triggeredCount += 1;
      }
    }

    return triggeredCount;
  }

  async processDueFixedAlarms(now: Date): Promise<number> {
    const fixedAlarms = await this.prisma.fixedAlarm.findMany({
      where: { isEnabled: true },
    });

    let triggeredCount = 0;

    for (const alarm of fixedAlarms) {
      const tz = alarm.timezone || 'Asia/Ho_Chi_Minh';
      const zoned = getZonedNow(now, tz);

      if (alarm.alarmTime !== zoned.hhmm) {
        continue;
      }

      const repeatDays = Array.isArray(alarm.repeatDays)
        ? alarm.repeatDays.filter((d): d is number => typeof d === 'number')
        : [];

      if (repeatDays.length > 0 && !repeatDays.includes(zoned.dayOfWeek)) {
        continue;
      }

      if (alarm.lastTriggeredAt && isSameMinuteInTimezone(alarm.lastTriggeredAt, now, tz)) {
        continue;
      }

      await this.prisma.fixedAlarm.update({
        where: { id: alarm.id },
        data: { lastTriggeredAt: now },
      });

      const sent = await this.mezonBot.sendFixedAlarmDm({
        targetMezonUserId: alarm.targetMezonUserId,
        targetUsername: alarm.targetUsername,
        alarmTime: alarm.alarmTime,
        note: alarm.note,
      });

      if (sent) {
        triggeredCount += 1;
      }
    }

    return triggeredCount;
  }

  private matchesSchedule(
    repeatDays: number[],
    scheduledDate: Date | null,
    todayDateStr: string,
    todayDayOfWeek: number,
  ): boolean {
    if (repeatDays.length > 0) {
      return repeatDays.includes(todayDayOfWeek);
    }
    if (scheduledDate) {
      const scheduledStr = scheduledDate.toISOString().slice(0, 10);
      return scheduledStr === todayDateStr;
    }
    return false;
  }
}
