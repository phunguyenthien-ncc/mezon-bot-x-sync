import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PostStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface UpsertAlarmInput {
  target_mezon_user_id?: string;
  alarm_time: string;
  scheduled_date?: string | null;
  repeat_days?: number[];
  timezone?: string;
  is_enabled?: boolean;
}

@Injectable()
export class AlarmsService {
  constructor(private readonly prisma: PrismaService) {}

  async upsertAlarm(postId: string, input: UpsertAlarmInput) {
    const post = await this.prisma.post.findUnique({ where: { id: postId } });
    if (!post) {
      throw new NotFoundException(`Không tìm thấy bài viết ${postId}`);
    }

    const repeatDays = [...new Set(input.repeat_days ?? [])].sort((a, b) => a - b);
    const scheduledDate = input.scheduled_date
      ? new Date(`${input.scheduled_date}T00:00:00.000Z`)
      : null;
    if (
      scheduledDate &&
      (Number.isNaN(scheduledDate.getTime()) ||
        scheduledDate.toISOString().slice(0, 10) !== input.scheduled_date)
    ) {
      throw new BadRequestException('scheduled_date không hợp lệ (định dạng YYYY-MM-DD)');
    }

    const targetMezonUserId = input.target_mezon_user_id?.trim() || post.authorMezonId;
    const isEnabled = input.is_enabled ?? true;
    const timezone = input.timezone || 'Asia/Ho_Chi_Minh';

    if (isEnabled && repeatDays.length === 0 && !scheduledDate) {
      throw new BadRequestException(
        'Báo thức đang bật phải có scheduled_date hoặc ít nhất 1 ngày trong repeat_days',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const alarm = await tx.postAlarm.upsert({
        where: { postId },
        create: {
          postId,
          targetMezonUserId,
          alarmTime: input.alarm_time,
          scheduledDate,
          repeatDays: repeatDays as unknown as Prisma.InputJsonValue,
          timezone,
          isEnabled,
        },
        update: {
          targetMezonUserId,
          alarmTime: input.alarm_time,
          scheduledDate,
          repeatDays: repeatDays as unknown as Prisma.InputJsonValue,
          timezone,
          isEnabled,
        },
      });

      if (isEnabled && post.status === PostStatus.pending) {
        await tx.post.update({
          where: { id: postId },
          data: { status: PostStatus.scheduled },
        });
      } else if (!isEnabled && post.status === PostStatus.scheduled) {
        await tx.post.update({
          where: { id: postId },
          data: { status: PostStatus.pending },
        });
      }

      return alarm;
    });
  }
}
