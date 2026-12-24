import { Module } from '@nestjs/common';
import { MezonModule } from '../mezon/mezon.module';
import { AlarmsCronService } from './alarms-cron.service';
import { AlarmsController } from './alarms.controller';
import { AlarmsService } from './alarms.service';
import { ContactsController } from './contacts.controller';
import { FixedAlarmsController } from './fixed-alarms.controller';

@Module({
  imports: [MezonModule],
  controllers: [AlarmsController, ContactsController, FixedAlarmsController],
  providers: [AlarmsService, AlarmsCronService],
  exports: [AlarmsService],
})
export class AlarmsModule {}
