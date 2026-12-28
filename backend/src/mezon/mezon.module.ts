import { forwardRef, Module } from '@nestjs/common';
import { PostsModule } from '../posts/posts.module';
import { MezonBotService } from './mezon-bot.service';

@Module({
  imports: [forwardRef(() => PostsModule)],
  providers: [MezonBotService],
  exports: [MezonBotService],
})
export class MezonModule {}
