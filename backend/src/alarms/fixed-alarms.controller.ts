import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { MezonBotService } from '../mezon/mezon-bot.service';
import { AlarmsService } from './alarms.service';

const alarmTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'alarm_time phải có định dạng HH:mm (vd: 09:30)');

const repeatDaysSchema = z.array(z.number().int().min(0).max(6)).max(7);

const mezonUserIdSchema = z
  .string()
  .trim()
  .regex(/^\d{15,20}$/, 'target_mezon_user_id phải là dãy số 15–20 chữ số');

const createFixedAlarmSchema = z.object({
  alarm_time: alarmTimeSchema,
  repeat_days: repeatDaysSchema.optional(),
  timezone: z.string().optional(),
  contact_id: z.string().uuid().nullable().optional(),
  target_mezon_user_id: mezonUserIdSchema,
  target_username: z.string().trim().min(1, 'target_username không được để trống'),
  note: z.string().trim().max(300).nullable().optional(),
  is_enabled: z.boolean().optional(),
});

const updateFixedAlarmSchema = z
  .object({
    alarm_time: alarmTimeSchema.optional(),
    repeat_days: repeatDaysSchema.optional(),
    contact_id: z.string().uuid().nullable().optional(),
    target_mezon_user_id: mezonUserIdSchema.optional(),
    target_username: z.string().trim().min(1).optional(),
    note: z.string().trim().max(300).nullable().optional(),
    is_enabled: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.alarm_time !== undefined ||
      data.repeat_days !== undefined ||
      data.contact_id !== undefined ||
      data.target_mezon_user_id !== undefined ||
      data.target_username !== undefined ||
      data.note !== undefined ||
      data.is_enabled !== undefined,
    { message: 'Cần cung cấp ít nhất một trường để cập nhật' },
  );

const bulkCreateFixedAlarmsSchema = z.object({
  alarm_times: z.array(alarmTimeSchema).min(1, 'Cần chọn ít nhất 1 khung giờ').max(24),
  repeat_days: repeatDaysSchema.optional(),
  timezone: z.string().optional(),
  contacts: z
    .array(
      z.object({
        contact_id: z.string().uuid().nullable().optional(),
        target_mezon_user_id: mezonUserIdSchema,
        target_username: z.string().trim().min(1),
      }),
    )
    .min(1, 'Cần chọn ít nhất 1 người nhận')
    .max(50),
  note: z.string().trim().max(300).nullable().optional(),
  is_enabled: z.boolean().optional(),
});

const bulkAssignFixedAlarmsSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
  contact_id: z.string().uuid().nullable().optional(),
  target_mezon_user_id: mezonUserIdSchema,
  target_username: z.string().trim().min(1),
});

@Controller('api/fixed-alarms')
export class FixedAlarmsController {
  constructor(
    private readonly alarmsService: AlarmsService,
    private readonly mezonBot: MezonBotService,
  ) {}

  @Get()
  async list() {
    return this.alarmsService.listFixedAlarms();
  }

  @Post()
  async create(@Body() rawBody: unknown) {
    const parsed = createFixedAlarmSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.alarmsService.createFixedAlarm(parsed.data);
  }

  @Post('bulk')
  @HttpCode(200)
  async bulkCreate(@Body() rawBody: unknown) {
    const parsed = bulkCreateFixedAlarmsSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.alarmsService.bulkCreateFixedAlarms(parsed.data);
  }

  @Post('bulk-assign')
  @HttpCode(200)
  async bulkAssign(@Body() rawBody: unknown) {
    const parsed = bulkAssignFixedAlarmsSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.alarmsService.bulkAssignFixedAlarms(parsed.data);
  }

  @Patch(':id')
  async update(@Param('id', new ParseUUIDPipe()) id: string, @Body() rawBody: unknown) {
    const parsed = updateFixedAlarmSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.alarmsService.updateFixedAlarm(id, parsed.data);
  }

  @Delete(':id')
  async remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.alarmsService.deleteFixedAlarm(id);
  }

  @Post(':id/test-dm')
  @HttpCode(200)
  async testDm(@Param('id', new ParseUUIDPipe()) id: string) {
    const alarm = await this.alarmsService.getFixedAlarmById(id);
    const sent = await this.mezonBot.sendFixedAlarmDm({
      targetMezonUserId: alarm.targetMezonUserId,
      targetUsername: alarm.targetUsername,
      alarmTime: alarm.alarmTime,
      note: alarm.note,
    });
    return { sent };
  }
}
