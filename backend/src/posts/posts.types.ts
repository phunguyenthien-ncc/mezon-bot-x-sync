export interface PostAttachment {
  url: string;
  mime_type: string;
  filename: string;
}

export interface IngestMezonMessageInput {
  mezonMessageId: string;
  mezonChannelId: string;
  authorMezonId: string;
  authorName: string;
  authorAvatarUrl?: string | null;
  rawContent: string;
  attachments: PostAttachment[];
}
