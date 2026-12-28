import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { MezonModule } from '../mezon/mezon.module';
import { FacebookPublisher } from './facebook.publisher';
import { PublishSchedulerCronService } from './publish-scheduler-cron.service';
import { PublicationsController } from './publications.controller';
import { PublicationsService } from './publications.service';
import { PUBLISHER_ADAPTERS, type PublisherAdapter } from './publisher.interface';
import { ThreadsPublisher } from './threads.publisher';
import { TokenRefreshCronService } from './token-refresh-cron.service';

@Module({
  imports: [MediaModule, MezonModule],
  controllers: [PublicationsController],
  providers: [
    PublicationsService,
    FacebookPublisher,
    ThreadsPublisher,
    {
      provide: PUBLISHER_ADAPTERS,
      useFactory: (
        facebookPublisher: FacebookPublisher,
        threadsPublisher: ThreadsPublisher,
      ): PublisherAdapter[] => [facebookPublisher, threadsPublisher],
      inject: [FacebookPublisher, ThreadsPublisher],
    },
    PublishSchedulerCronService,
    TokenRefreshCronService,
  ],
  exports: [
    PublicationsService,
    FacebookPublisher,
    ThreadsPublisher,
    PUBLISHER_ADAPTERS,
    PublishSchedulerCronService,
    TokenRefreshCronService,
  ],
})
export class PublicationsModule {}
