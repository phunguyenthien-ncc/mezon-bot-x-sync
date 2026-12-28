import { Module } from '@nestjs/common';
import { MezonModule } from '../mezon/mezon.module';
import { PublicationsController } from './publications.controller';
import { PublicationsService } from './publications.service';
import { PUBLISHER_ADAPTERS } from './publisher.interface';
import { ThreadsPublisher } from './threads.publisher';

@Module({
  imports: [MezonModule],
  controllers: [PublicationsController],
  providers: [
    PublicationsService,
    ThreadsPublisher,
    {
      provide: PUBLISHER_ADAPTERS,
      useFactory: (threadsPublisher: ThreadsPublisher) => [threadsPublisher],
      inject: [ThreadsPublisher],
    },
  ],
  exports: [PublicationsService, ThreadsPublisher, PUBLISHER_ADAPTERS],
})
export class PublicationsModule {}
