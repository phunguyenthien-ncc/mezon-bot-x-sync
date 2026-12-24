import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { AlarmsService } from './alarms.service';

const mezonUserIdSchema = z
  .string()
  .trim()
  .regex(/^\d{15,20}$/, 'mezon_user_id phải là dãy số 15–20 chữ số');

const upsertContactSchema = z.object({
  username: z.string().trim().min(1, 'username không được để trống').max(100),
  mezon_user_id: mezonUserIdSchema,
});

@Controller('api/contacts')
export class ContactsController {
  constructor(private readonly alarmsService: AlarmsService) {}

  @Get()
  async list() {
    return this.alarmsService.listContacts();
  }

  @Post()
  async upsert(@Body() rawBody: unknown) {
    const parsed = upsertContactSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.alarmsService.upsertContact(parsed.data);
  }

  @Delete(':id')
  async remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.alarmsService.deleteContact(id);
  }
}
