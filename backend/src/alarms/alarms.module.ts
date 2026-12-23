import { Module } from '@nestjs/common';
import { MezonModule } from '../mezon/mezon.module';
import { AlarmsCronService } from './alarms-cron.service';
import { AlarmsController } from './alarms.controller';
import { AlarmsService } from './alarms.service';

@Module({
  imports: [MezonModule],
  controllers: [AlarmsController],
  providers: [AlarmsService, AlarmsCronService],
  exports: [AlarmsService],
})
export class AlarmsModule {}
