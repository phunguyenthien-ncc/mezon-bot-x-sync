import { forwardRef, Module } from '@nestjs/common';
import { MezonModule } from '../mezon/mezon.module';
import { LlmService } from './llm.service';
import { PostsController } from './posts.controller';
import { PostsService } from './posts.service';

@Module({
  imports: [forwardRef(() => MezonModule)],
  controllers: [PostsController],
  providers: [PostsService, LlmService],
  exports: [PostsService, LlmService],
})
export class PostsModule {}
