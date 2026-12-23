import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_CONFIG, type AppConfig, loadAppConfig } from './config/app-config';
import { HealthController } from './health.controller';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: (): AppConfig => loadAppConfig(process.env),
    },
  ],
})
export class AppModule {}
