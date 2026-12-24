import { Module } from '@nestjs/common';
import { LlmService } from './llm.service';
import { PostsController } from './posts.controller';
import { PostsService } from './posts.service';

@Module({
  controllers: [PostsController],
  providers: [PostsService, LlmService],
  exports: [PostsService, LlmService],
})
export class PostsModule {}
