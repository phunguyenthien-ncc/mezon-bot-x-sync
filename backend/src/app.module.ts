import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AlarmsModule } from './alarms/alarms.module';
import { AppConfigModule } from './config/app-config.module';
import { HealthController } from './health.controller';
import { MediaModule } from './media/media.module';
import { MezonModule } from './mezon/mezon.module';
import { PostsModule } from './posts/posts.module';
import { PrismaModule } from './prisma/prisma.module';
import { PublicationsModule } from './publications/publications.module';
import { SettingsModule } from './settings/settings.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    AppConfigModule,
    PrismaModule,
    PostsModule,
    MediaModule,
    MezonModule,
    AlarmsModule,
    SettingsModule,
    PublicationsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
