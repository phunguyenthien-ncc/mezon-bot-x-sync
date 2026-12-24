import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AlarmsCronService } from '../src/alarms/alarms-cron.service';
import { AlarmsService } from '../src/alarms/alarms.service';
import { ContactsController } from '../src/alarms/contacts.controller';
import { FixedAlarmsController } from '../src/alarms/fixed-alarms.controller';
import type { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PrismaService } from '../src/prisma/prisma.service';

describe('Contacts & Fixed Alarms', () => {
  describe('ContactsController', () => {
    it('validates and upserts a contact', async () => {
      const service = {
        listContacts: jest.fn(),
        upsertContact: jest.fn().mockResolvedValue({
          id: '11111111-1111-4111-8111-111111111111',
          username: 'alice',
          mezonUserId: '1942867974385831936',
        }),
        deleteContact: jest.fn(),
      } as unknown as AlarmsService;

      const controller = new ContactsController(service);
      await expect(
        controller.upsert({ username: '', mezon_user_id: '1942867974385831936' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        controller.upsert({ username: 'alice', mezon_user_id: 'not-numeric' }),
      ).rejects.toThrow(BadRequestException);

      const saved = await controller.upsert({
        username: 'alice',
        mezon_user_id: '1942867974385831936',
      });
      expect(saved.username).toBe('alice');
      expect(service.upsertContact).toHaveBeenCalledWith({
        username: 'alice',
        mezon_user_id: '1942867974385831936',
      });
    });
  });

  describe('FixedAlarmsController', () => {
    it('validates alarm_time and creates fixed alarm', async () => {
      const service = {
        listFixedAlarms: jest.fn(),
        createFixedAlarm: jest.fn().mockResolvedValue({ id: 'fa-1', alarmTime: '09:30' }),
        updateFixedAlarm: jest.fn(),
        deleteFixedAlarm: jest.fn(),
      } as unknown as AlarmsService;

      const controller = new FixedAlarmsController(service, {} as MezonBotService);
      await expect(
        controller.create({
          alarm_time: '9:30',
          target_mezon_user_id: '1942867974385831936',
          target_username: 'alice',
        }),
      ).rejects.toThrow(BadRequestException);

      const created = await controller.create({
        alarm_time: '09:30',
        repeat_days: [1, 3, 5],
        target_mezon_user_id: '1942867974385831936',
        target_username: 'alice',
      });
      expect(created.alarmTime).toBe('09:30');
    });

    it('bulk creates and bulk assigns fixed alarms', async () => {
      const service = {
        listFixedAlarms: jest.fn(),
        createFixedAlarm: jest.fn(),
        updateFixedAlarm: jest.fn(),
        deleteFixedAlarm: jest.fn(),
        bulkCreateFixedAlarms: jest.fn().mockResolvedValue({ created: [], createdCount: 6 }),
        bulkAssignFixedAlarms: jest.fn().mockResolvedValue({ updatedCount: 3 }),
      } as unknown as AlarmsService;

      const controller = new FixedAlarmsController(service, {} as MezonBotService);
      const bulkRes = await controller.bulkCreate({
        alarm_times: ['07:00', '09:00', '11:00'],
        repeat_days: [],
        contacts: [
          { target_mezon_user_id: '1942867974385831936', target_username: 'alice' },
          { target_mezon_user_id: '1950583386749800448', target_username: 'bob' },
        ],
      });
      expect(bulkRes.createdCount).toBe(6);

      const assignRes = await controller.bulkAssign({
        ids: [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222',
          '33333333-3333-4333-8333-333333333333',
        ],
        target_mezon_user_id: '1950583386749800448',
        target_username: 'bob',
      });
      expect(assignRes.updatedCount).toBe(3);
    });
  });

  describe('AlarmsService contact & fixed alarm methods', () => {
    it('throws NotFoundException when deleting missing contact or fixed alarm', async () => {
      const prisma = {
        mezonContact: { findUnique: jest.fn().mockResolvedValue(null) },
        fixedAlarm: { findUnique: jest.fn().mockResolvedValue(null) },
      } as unknown as PrismaService;

      const service = new AlarmsService(prisma);
      await expect(service.deleteContact('missing')).rejects.toThrow(NotFoundException);
      await expect(service.deleteFixedAlarm('missing')).rejects.toThrow(NotFoundException);
    });
  });

  describe('AlarmsCronService.processDueFixedAlarms', () => {
    it('sends DM via MezonBotService when fixed alarm matches time and day', async () => {
      const fixedAlarmUpdate = jest.fn().mockResolvedValue({});
      const prisma = {
        fixedAlarm: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'fa-1',
              alarmTime: '09:00',
              repeatDays: [4], // Thursday in UTC+7 for 2026-12-24T02:00:00Z (09:00 VN)
              timezone: 'Asia/Ho_Chi_Minh',
              targetMezonUserId: 'user-1',
              targetUsername: 'alice',
              note: 'Đăng bài sáng',
              isEnabled: true,
              lastTriggeredAt: null,
            },
          ]),
          update: fixedAlarmUpdate,
        },
      } as unknown as PrismaService;

      const mezonBot = {
        sendFixedAlarmDm: jest.fn().mockResolvedValue(true),
      } as unknown as MezonBotService;

      const cron = new AlarmsCronService(prisma, mezonBot);
      const count = await cron.processDueFixedAlarms(new Date('2026-12-24T02:00:00.000Z'));

      expect(count).toBe(1);
      expect(fixedAlarmUpdate).toHaveBeenCalledTimes(1);
      expect(mezonBot.sendFixedAlarmDm).toHaveBeenCalledWith({
        targetMezonUserId: 'user-1',
        targetUsername: 'alice',
        alarmTime: '09:00',
        note: 'Đăng bài sáng',
      });
    });
  });
});
