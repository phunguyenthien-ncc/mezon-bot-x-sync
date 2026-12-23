import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AlarmsModule } from './alarms/alarms.module';
import { APP_CONFIG, type AppConfig, loadAppConfig } from './config/app-config';
import { HealthController } from './health.controller';
import { MezonModule } from './mezon/mezon.module';
import { PostsModule } from './posts/posts.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [ScheduleModule.forRoot(), PrismaModule, PostsModule, MezonModule, AlarmsModule],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: (): AppConfig => loadAppConfig(process.env),
    },
  ],
})
export class AppModule {}
