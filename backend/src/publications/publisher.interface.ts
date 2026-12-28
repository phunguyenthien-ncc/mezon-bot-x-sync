import type { SocialPlatform } from '@prisma/client';
import type { PostAttachment } from '../posts/posts.types';

export const PUBLISHER_ADAPTERS = Symbol('PUBLISHER_ADAPTERS');

export interface PublishInput {
  postId: string;
  content: string;
  includeUrl: boolean;
  customUrl: string | null;
  attachments: PostAttachment[];
  accessToken: string;
  externalAccountId: string;
}

export interface PublishResult {
  externalPostId: string;
  externalUrl?: string | null;
}

export interface PublisherAdapter {
  readonly platform: SocialPlatform;
  publish(input: PublishInput): Promise<PublishResult>;
}
