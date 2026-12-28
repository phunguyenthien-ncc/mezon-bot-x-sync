import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { FacebookPublisher } from './facebook.publisher';
import { PublicationsController } from './publications.controller';
import { PublicationsService } from './publications.service';
import { PUBLISHER_ADAPTERS, type PublisherAdapter } from './publisher.interface';

@Module({
  imports: [MediaModule],
  controllers: [PublicationsController],
  providers: [
    FacebookPublisher,
    {
      provide: PUBLISHER_ADAPTERS,
      useFactory: (facebookPublisher: FacebookPublisher): PublisherAdapter[] => [facebookPublisher],
      inject: [FacebookPublisher],
    },
    PublicationsService,
  ],
  exports: [PublicationsService, FacebookPublisher, PUBLISHER_ADAPTERS],
})
export class PublicationsModule {}
