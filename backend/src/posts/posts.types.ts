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
  rawContent: string;
  attachments: PostAttachment[];
}
