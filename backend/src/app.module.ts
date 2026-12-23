import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AlarmsModule } from './alarms/alarms.module';
import { AppConfigModule } from './config/app-config.module';
import { HealthController } from './health.controller';
import { MezonModule } from './mezon/mezon.module';
import { PostsModule } from './posts/posts.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    AppConfigModule,
    PrismaModule,
    PostsModule,
    MezonModule,
    AlarmsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
