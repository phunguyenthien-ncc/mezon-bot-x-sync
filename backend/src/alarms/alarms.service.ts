import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PostStatus, Prisma } from '@prisma/client';
import { MezonBotService } from '../mezon/mezon-bot.service';
import { PrismaService } from '../prisma/prisma.service';

export interface UpsertAlarmInput {
  target_mezon_user_id?: string;
  alarm_time: string;
  scheduled_date?: string | null;
  repeat_days?: number[];
  timezone?: string;
  is_enabled?: boolean;
}

export interface UpsertContactInput {
  username: string;
  mezon_user_id: string;
}

export interface CreateFixedAlarmInput {
  alarm_time: string;
  repeat_days?: number[];
  timezone?: string;
  contact_id?: string | null;
  target_mezon_user_id: string;
  target_username: string;
  note?: string | null;
  is_enabled?: boolean;
}

export interface UpdateFixedAlarmInput {
  alarm_time?: string;
  repeat_days?: number[];
  contact_id?: string | null;
  target_mezon_user_id?: string;
  target_username?: string;
  note?: string | null;
  is_enabled?: boolean;
}

export interface BulkCreateFixedAlarmsInput {
  alarm_times: string[];
  repeat_days?: number[];
  timezone?: string;
  contacts: Array<{
    contact_id?: string | null;
    target_mezon_user_id: string;
    target_username: string;
  }>;
  note?: string | null;
  is_enabled?: boolean;
}

export interface BulkAssignFixedAlarmsInput {
  ids: string[];
  contact_id?: string | null;
  target_mezon_user_id: string;
  target_username: string;
}

@Injectable()
export class AlarmsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly mezonBotService?: MezonBotService,
  ) {}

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

  async listContacts() {
    const contacts = await this.prisma.mezonContact.findMany({
      orderBy: [{ username: 'asc' }, { createdAt: 'desc' }],
    });
    if (!this.mezonBotService || contacts.length === 0) {
      return contacts;
    }
    return Promise.all(
      contacts.map(async (contact) => {
        if (contact.avatarUrl) return contact;
        const liveAvatar = await this.mezonBotService!.getUserAvatarUrl(contact.mezonUserId);
        if (!liveAvatar) return contact;
        await this.prisma.mezonContact
          .update({ where: { id: contact.id }, data: { avatarUrl: liveAvatar } })
          .catch(() => undefined);
        return { ...contact, avatarUrl: liveAvatar };
      }),
    );
  }

  async upsertContact(input: UpsertContactInput) {
    const username = input.username.trim();
    const mezonUserId = input.mezon_user_id.trim();
    let avatarUrl = (await this.mezonBotService?.getUserAvatarUrl(mezonUserId)) ?? null;
    if (!avatarUrl) {
      const latestPost = await this.prisma.post
        .findFirst({
          where: { authorMezonId: mezonUserId, authorAvatarUrl: { not: null } },
          orderBy: { createdAt: 'desc' },
          select: { authorAvatarUrl: true },
        })
        .catch(() => null);
      avatarUrl = latestPost?.authorAvatarUrl ?? null;
    }

    return this.prisma.mezonContact.upsert({
      where: { mezonUserId },
      create: { username, mezonUserId, avatarUrl },
      update: avatarUrl ? { username, avatarUrl } : { username },
    });
  }

  async deleteContact(id: string) {
    const existing = await this.prisma.mezonContact.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy contact ${id}`);
    }
    await this.prisma.mezonContact.delete({ where: { id } });
    return { deleted: true };
  }

  async listFixedAlarms() {
    return this.prisma.fixedAlarm.findMany({
      orderBy: [{ alarmTime: 'asc' }, { createdAt: 'desc' }],
      include: { contact: true },
    });
  }

  async createFixedAlarm(input: CreateFixedAlarmInput) {
    const repeatDays = [...new Set(input.repeat_days ?? [])].sort((a, b) => a - b);
    let targetMezonUserId = input.target_mezon_user_id.trim();
    let targetUsername = input.target_username.trim();
    const contactId: string | null = input.contact_id ?? null;

    if (contactId) {
      const contact = await this.prisma.mezonContact.findUnique({ where: { id: contactId } });
      if (!contact) {
        throw new NotFoundException(`Không tìm thấy contact ${contactId}`);
      }
      targetMezonUserId = contact.mezonUserId;
      targetUsername = contact.username;
    }

    return this.prisma.fixedAlarm.create({
      data: {
        alarmTime: input.alarm_time,
        repeatDays: repeatDays as unknown as Prisma.InputJsonValue,
        timezone: input.timezone || 'Asia/Ho_Chi_Minh',
        contactId,
        targetMezonUserId,
        targetUsername,
        note: input.note?.trim() || null,
        isEnabled: input.is_enabled ?? true,
      },
      include: { contact: true },
    });
  }

  async updateFixedAlarm(id: string, input: UpdateFixedAlarmInput) {
    const existing = await this.prisma.fixedAlarm.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy lịch báo thức cố định ${id}`);
    }

    const data: Prisma.FixedAlarmUpdateInput = {};
    if (input.alarm_time !== undefined) data.alarmTime = input.alarm_time;
    if (input.repeat_days !== undefined) {
      const repeatDays = [...new Set(input.repeat_days)].sort((a, b) => a - b);
      data.repeatDays = repeatDays as unknown as Prisma.InputJsonValue;
    }
    if (input.note !== undefined) {
      data.note = input.note?.trim() || null;
    }
    if (input.is_enabled !== undefined) {
      data.isEnabled = input.is_enabled;
    }

    if (input.contact_id !== undefined) {
      if (input.contact_id === null) {
        data.contact = { disconnect: true };
        if (input.target_mezon_user_id !== undefined) {
          data.targetMezonUserId = input.target_mezon_user_id.trim();
        }
        if (input.target_username !== undefined) {
          data.targetUsername = input.target_username.trim();
        }
      } else {
        const contact = await this.prisma.mezonContact.findUnique({
          where: { id: input.contact_id },
        });
        if (!contact) {
          throw new NotFoundException(`Không tìm thấy contact ${input.contact_id}`);
        }
        data.contact = { connect: { id: contact.id } };
        data.targetMezonUserId = contact.mezonUserId;
        data.targetUsername = contact.username;
      }
    } else {
      if (input.target_mezon_user_id !== undefined) {
        data.targetMezonUserId = input.target_mezon_user_id.trim();
      }
      if (input.target_username !== undefined) {
        data.targetUsername = input.target_username.trim();
      }
    }

    return this.prisma.fixedAlarm.update({
      where: { id },
      data,
      include: { contact: true },
    });
  }

  async deleteFixedAlarm(id: string) {
    const existing = await this.prisma.fixedAlarm.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy lịch báo thức cố định ${id}`);
    }
    await this.prisma.fixedAlarm.delete({ where: { id } });
    return { deleted: true };
  }

  async bulkCreateFixedAlarms(input: BulkCreateFixedAlarmsInput) {
    const uniqueTimes = [...new Set(input.alarm_times)].sort();
    const repeatDays = [...new Set(input.repeat_days ?? [])].sort((a, b) => a - b);
    const timezone = input.timezone || 'Asia/Ho_Chi_Minh';
    const note = input.note?.trim() || null;
    const isEnabled = input.is_enabled ?? true;

    const existing = await this.prisma.fixedAlarm.findMany({
      where: { alarmTime: { in: uniqueTimes } },
      select: { alarmTime: true, targetMezonUserId: true },
    });
    const existingKeys = new Set(existing.map((e) => `${e.alarmTime}::${e.targetMezonUserId}`));

    const created = [];
    for (const alarmTime of uniqueTimes) {
      for (const c of input.contacts) {
        const userId = c.target_mezon_user_id.trim();
        const username = c.target_username.trim();
        const key = `${alarmTime}::${userId}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);

        const row = await this.prisma.fixedAlarm.create({
          data: {
            alarmTime,
            repeatDays: repeatDays as unknown as Prisma.InputJsonValue,
            timezone,
            contactId: c.contact_id ?? null,
            targetMezonUserId: userId,
            targetUsername: username,
            note,
            isEnabled,
          },
          include: { contact: true },
        });
        created.push(row);
      }
    }

    return { created, createdCount: created.length };
  }

  async bulkAssignFixedAlarms(input: BulkAssignFixedAlarmsInput) {
    let targetMezonUserId = input.target_mezon_user_id.trim();
    let targetUsername = input.target_username.trim();
    const contactId: string | null = input.contact_id ?? null;

    if (contactId) {
      const contact = await this.prisma.mezonContact.findUnique({ where: { id: contactId } });
      if (!contact) {
        throw new NotFoundException(`Không tìm thấy contact ${contactId}`);
      }
      targetMezonUserId = contact.mezonUserId;
      targetUsername = contact.username;
    }

    const result = await this.prisma.fixedAlarm.updateMany({
      where: { id: { in: input.ids } },
      data: {
        contactId,
        targetMezonUserId,
        targetUsername,
      },
    });

    return { updatedCount: result.count };
  }

  async getFixedAlarmById(id: string) {
    const alarm = await this.prisma.fixedAlarm.findUnique({
      where: { id },
      include: { contact: true },
    });
    if (!alarm) {
      throw new NotFoundException(`Không tìm thấy lịch báo thức cố định ${id}`);
    }
    return alarm;
  }
}
