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
  authorAvatarUrl?: string | null;
  rawContent: string;
  finalContent: string;
  contentHash: string;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  includeUrl: boolean;
  customUrl: string | null;
  includeClanInvite: boolean;
  attachments: PostAttachment[];
  status: PostStatus;
  createdAt: string;
  postedAt: string | null;
  alarm?: PostAlarm | null;
  duplicateOf?: PostDuplicateRef | null;
  publications?: PostPublication[];
}

export type PostSortOption =
  | 'priority'
  | 'priority_oldest'
  | 'newest'
  | 'oldest'
  | 'author_asc'
  | 'author_desc';

export interface PostStatusCounts {
  all: number;
  pending: number;
  scheduled: number;
  posted: number;
  ignored: number;
}

export interface PostsListResponse {
  items: Post[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  statusCounts?: PostStatusCounts;
}

export type PostPlatformFilter = 'all' | 'x' | SocialPlatform;

export interface ListPostsParams {
  page?: number;
  limit?: number;
  status?: PostStatus;
  isDuplicate?: boolean;
  search?: string;
  sort?: PostSortOption;
  platform?: 'x' | SocialPlatform;
  publicationStatus?: PublicationStatus;
}

export interface UpdatePostPayload {
  final_content?: string;
  include_url?: boolean;
  custom_url?: string | null;
  include_clan_invite?: boolean;
  status?: PostStatus;
}

export interface ClanInviteSettings {
  clanInviteUrl: string | null;
  clanInvitePrefix: string;
  socialFooterEnabled: boolean;
  socialFooterText: string;
  updatedAt: string | null;
}

export interface UpdateClanInviteSettingsPayload {
  clan_invite_url?: string | null;
  clan_invite_prefix?: string;
  social_footer_enabled?: boolean;
  social_footer_text?: string;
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

export type SummarizePlatform = 'x' | 'threads' | 'facebook';

export interface SummarizePostPayload {
  content?: string;
  platform?: SummarizePlatform;
  previous_summary?: string;
  feedback?: string;
}

export interface SummarizePostResponse {
  summary: string;
  model: string;
  platform?: SummarizePlatform;
}

export interface MezonContact {
  id: string;
  username: string;
  mezonUserId: string;
  avatarUrl?: string | null;
  createdAt: string;
}

export interface UpsertContactPayload {
  username: string;
  mezon_user_id: string;
}

export interface FixedAlarm {
  id: string;
  alarmTime: string;
  repeatDays: number[];
  timezone: string;
  contactId: string | null;
  targetMezonUserId: string;
  targetUsername: string;
  note: string | null;
  isEnabled: boolean;
  lastTriggeredAt: string | null;
  createdAt: string;
  contact?: MezonContact | null;
}

export interface CreateFixedAlarmPayload {
  alarm_time: string;
  repeat_days?: number[];
  timezone?: string;
  contact_id?: string | null;
  target_mezon_user_id: string;
  target_username: string;
  note?: string | null;
  is_enabled?: boolean;
}

export interface UpdateFixedAlarmPayload {
  alarm_time?: string;
  repeat_days?: number[];
  contact_id?: string | null;
  target_mezon_user_id?: string;
  target_username?: string;
  note?: string | null;
  is_enabled?: boolean;
}

export interface BulkCreateFixedAlarmsPayload {
  alarm_times: string[];
  repeat_days?: number[];
  timezone?: string;
  contacts: Array<{
    contact_id?: string | null;
    target_mezon_user_id: string;
    target_username: string;
  }>;
  note?: string | null;
  is_enabled?: boolean;
}

export interface BulkAssignFixedAlarmsPayload {
  ids: string[];
  contact_id?: string | null;
  target_mezon_user_id: string;
  target_username: string;
}

export type SocialPlatform = 'facebook' | 'threads';

export type PublicationStatus = 'pending' | 'approved' | 'publishing' | 'published' | 'failed';

export interface SocialAccount {
  id: string;
  platform: SocialPlatform;
  accountName: string;
  externalId: string;
  hasToken: boolean;
  tokenExpiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertSocialAccountPayload {
  platform: SocialPlatform;
  account_name: string;
  external_id: string;
  access_token: string;
  token_expires_at?: string | null;
  is_active?: boolean;
}

export interface UpdateSocialAccountPayload {
  account_name?: string;
  access_token?: string;
  token_expires_at?: string | null;
  is_active?: boolean;
}

export interface PostPublication {
  id: string;
  postId: string;
  socialAccountId: string | null;
  platform: SocialPlatform;
  status: PublicationStatus;
  scheduledAt: string | null;
  retryCount: number;
  lastError: string | null;
  externalPostId: string | null;
  externalUrl: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SchedulePublicationPayload {
  platform: SocialPlatform;
  social_account_id?: string | null;
  scheduled_at?: string | null;
  status?: 'pending' | 'approved';
}

export interface BulkSchedulePublicationsPayload {
  post_ids: string[];
  platforms: SocialPlatform[];
  start_date: string;
  time_slots: string[];
  timezone_offset_minutes: number;
}

export interface BulkSchedulePublicationsResponse {
  scheduledPostsCount: number;
  createdOrUpdatedCount: number;
  scheduledTimes: string[];
  timeSlots: string[];
}
