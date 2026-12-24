export type PostStatus = 'pending' | 'scheduled' | 'posted' | 'ignored';

export interface PostAttachment {
  url: string;
  mime_type: string;
  filename: string;
}

export interface PostDuplicateRef {
  id: string;
  authorName: string;
  rawContent?: string;
  createdAt: string;
}

export interface PostAlarm {
  id: string;
  postId: string;
  targetMezonUserId: string;
  alarmTime: string;
  scheduledDate: string | null;
  repeatDays: number[];
  timezone: string;
  isEnabled: boolean;
  lastTriggeredAt: string | null;
}

export interface Post {
  id: string;
  mezonMessageId: string;
  mezonChannelId: string;
  authorMezonId: string;
  authorName: string;
  rawContent: string;
  finalContent: string;
  contentHash: string;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  includeUrl: boolean;
  customUrl: string | null;
  attachments: PostAttachment[];
  status: PostStatus;
  createdAt: string;
  postedAt: string | null;
  alarm?: PostAlarm | null;
  duplicateOf?: PostDuplicateRef | null;
}

export interface PostsListResponse {
  items: Post[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ListPostsParams {
  page?: number;
  limit?: number;
  status?: PostStatus;
  isDuplicate?: boolean;
  search?: string;
}

export interface UpdatePostPayload {
  final_content?: string;
  include_url?: boolean;
  custom_url?: string | null;
  status?: PostStatus;
}

export interface UpsertAlarmPayload {
  target_mezon_user_id?: string;
  alarm_time: string;
  scheduled_date?: string | null;
  repeat_days?: number[];
  timezone?: string;
  is_enabled?: boolean;
}

export interface HealthResponse {
  status: string;
  timestamp: string;
}

export type QueuePostStatus = Extract<PostStatus, 'pending' | 'scheduled'>;

export interface BulkDeleteQueuePayload {
  ids?: string[];
  all?: boolean;
  status?: QueuePostStatus;
}

export interface BulkDeleteQueueResponse {
  deletedCount: number;
}
