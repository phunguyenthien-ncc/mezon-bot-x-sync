import { BadRequestException, Body, Controller, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { AlarmsService } from './alarms.service';

const upsertAlarmSchema = z.object({
  target_mezon_user_id: z.string().trim().optional(),
  alarm_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'alarm_time phải có định dạng HH:mm (vd: 09:30)'),
  scheduled_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'scheduled_date phải có định dạng YYYY-MM-DD')
    .nullable()
    .optional(),
  repeat_days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  timezone: z
    .string()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'timezone không hợp lệ')
    .optional(),
  is_enabled: z.boolean().optional(),
});

@Controller('api/posts/:id/alarm')
export class AlarmsController {
  constructor(private readonly alarmsService: AlarmsService) {}

  @Put()
  async upsert(@Param('id', new ParseUUIDPipe()) postId: string, @Body() rawBody: unknown) {
    const parsed = upsertAlarmSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.alarmsService.upsertAlarm(postId, parsed.data);
  }
}
