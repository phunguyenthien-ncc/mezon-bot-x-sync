import { Module } from '@nestjs/common';
import { MezonModule } from '../mezon/mezon.module';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';

@Module({
  imports: [MezonModule],
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
