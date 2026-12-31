import type {
  BulkAssignFixedAlarmsPayload,
  BulkCreateFixedAlarmsPayload,
  BulkDeleteQueuePayload,
  BulkDeleteQueueResponse,
  BulkSchedulePublicationsPayload,
  BulkSchedulePublicationsResponse,
  ClanInviteSettings,
  CreateFixedAlarmPayload,
  FixedAlarm,
  HealthResponse,
  ListPostsParams,
  MezonContact,
  Post,
  PostAlarm,
  PostPublication,
  PostsListResponse,
  SchedulePublicationPayload,
  SocialAccount,
  SocialPlatform,
  SummarizePostPayload,
  SummarizePostResponse,
  UpdateClanInviteSettingsPayload,
  UpdateFixedAlarmPayload,
  UpdatePostPayload,
  UpdateSocialAccountPayload,
  UpsertAlarmPayload,
  UpsertContactPayload,
  UpsertSocialAccountPayload,
} from '../types/post';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
const pendingPostUpdates = new Map<string, Promise<Post>>();
let pendingClanInviteUpdate: Promise<ClanInviteSettings> | null = null;

function updateClanInviteSettingsInOrder(
  payload: UpdateClanInviteSettingsPayload,
): Promise<ClanInviteSettings> {
  const previous = pendingClanInviteUpdate;
  const update = () =>
    requestJson<ClanInviteSettings>('/api/settings/clan-invite', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  const current = previous ? previous.then(update, update) : update();
  pendingClanInviteUpdate = current;
  void current
    .finally(() => {
      if (pendingClanInviteUpdate === current) pendingClanInviteUpdate = null;
    })
    .catch(() => undefined);
  return current;
}

function updatePostInOrder(id: string, payload: UpdatePostPayload): Promise<Post> {
  const previous = pendingPostUpdates.get(id);
  const update = () => requestJson<Post>(`/api/posts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  const current = previous ? previous.then(update, update) : update();
  pendingPostUpdates.set(id, current);
  void current.finally(() => {
    if (pendingPostUpdates.get(id) === current) pendingPostUpdates.delete(id);
  }).catch(() => undefined);
  return current;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Yêu cầu thất bại (HTTP ${response.status})`;
    let details: unknown;
    try {
      const body = (await response.json()) as { message?: string | string[] };
      details = body;
      if (typeof body?.message === 'string') {
        message = body.message;
      } else if (Array.isArray(body?.message) && body.message.length > 0) {
        message = body.message.join(', ');
      }
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new ApiError(response.status, message, details);
  }

  return (await response.json()) as T;
}

export const apiClient = {
  checkHealth(): Promise<HealthResponse> {
    return requestJson<HealthResponse>('/api/health');
  },

  signMediaUrl(
    mediaUrl: string,
    options?: { channelId?: string; refresh?: boolean },
  ): Promise<{ url: string; signed: boolean }> {
    const query = new URLSearchParams({ url: mediaUrl });
    if (options?.channelId) query.set('channel_id', options.channelId);
    if (options?.refresh) query.set('refresh', '1');
    return requestJson<{ url: string; signed: boolean }>(`/api/media/sign?${query.toString()}`);
  },

  listPosts(params: ListPostsParams = {}): Promise<PostsListResponse> {
    const query = new URLSearchParams();
    if (params.page !== undefined) query.set('page', String(params.page));
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    if (params.status) query.set('status', params.status);
    if (typeof params.isDuplicate === 'boolean') {
      query.set('is_duplicate', String(params.isDuplicate));
    }
    if (params.search?.trim()) {
      query.set('search', params.search.trim());
    }
    if (params.sort) {
      query.set('sort', params.sort);
    }
    if (params.platform) {
      query.set('platform', params.platform);
    }
    if (params.publicationStatus) {
      query.set('publication_status', params.publicationStatus);
    }
    const qs = query.toString();
    return requestJson<PostsListResponse>(`/api/posts${qs ? `?${qs}` : ''}`);
  },

  async getPost(id: string): Promise<Post> {
    await pendingPostUpdates.get(id)?.catch(() => undefined);
    return requestJson<Post>(`/api/posts/${encodeURIComponent(id)}`);
  },

  updatePost(id: string, payload: UpdatePostPayload): Promise<Post> {
    return updatePostInOrder(id, payload);
  },

  async getClanInviteSettings(): Promise<ClanInviteSettings> {
    await pendingClanInviteUpdate?.catch(() => undefined);
    return requestJson<ClanInviteSettings>('/api/settings/clan-invite');
  },

  updateClanInviteSettings(
    payload: UpdateClanInviteSettingsPayload,
  ): Promise<ClanInviteSettings> {
    return updateClanInviteSettingsInOrder(payload);
  },

  summarizePost(id: string, payload: SummarizePostPayload = {}): Promise<SummarizePostResponse> {
    return requestJson<SummarizePostResponse>(`/api/posts/${encodeURIComponent(id)}/summarize`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  upsertAlarm(id: string, payload: UpsertAlarmPayload): Promise<PostAlarm> {
    return requestJson<PostAlarm>(`/api/posts/${encodeURIComponent(id)}/alarm`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  bulkDeleteQueuePosts(payload: BulkDeleteQueuePayload): Promise<BulkDeleteQueueResponse> {
    return requestJson<BulkDeleteQueueResponse>('/api/posts/bulk-delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deletePost(id: string): Promise<{ deleted: boolean; id: string }> {
    return requestJson<{ deleted: boolean; id: string }>(`/api/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  listContacts(): Promise<MezonContact[]> {
    return requestJson<MezonContact[]>('/api/contacts');
  },

  upsertContact(payload: UpsertContactPayload): Promise<MezonContact> {
    return requestJson<MezonContact>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteContact(id: string): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>(`/api/contacts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  listFixedAlarms(): Promise<FixedAlarm[]> {
    return requestJson<FixedAlarm[]>('/api/fixed-alarms');
  },

  createFixedAlarm(payload: CreateFixedAlarmPayload): Promise<FixedAlarm> {
    return requestJson<FixedAlarm>('/api/fixed-alarms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateFixedAlarm(id: string, payload: UpdateFixedAlarmPayload): Promise<FixedAlarm> {
    return requestJson<FixedAlarm>(`/api/fixed-alarms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteFixedAlarm(id: string): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>(`/api/fixed-alarms/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  bulkCreateFixedAlarms(
    payload: BulkCreateFixedAlarmsPayload,
  ): Promise<{ created: FixedAlarm[]; createdCount: number }> {
    return requestJson<{ created: FixedAlarm[]; createdCount: number }>('/api/fixed-alarms/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  bulkAssignFixedAlarms(
    payload: BulkAssignFixedAlarmsPayload,
  ): Promise<{ updatedCount: number }> {
    return requestJson<{ updatedCount: number }>('/api/fixed-alarms/bulk-assign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  testFixedAlarmDm(id: string): Promise<{ sent: boolean }> {
    return requestJson<{ sent: boolean }>(`/api/fixed-alarms/${encodeURIComponent(id)}/test-dm`, {
      method: 'POST',
    });
  },

  listSocialAccounts(platform?: SocialPlatform): Promise<SocialAccount[]> {
    const qs = platform ? `?platform=${encodeURIComponent(platform)}` : '';
    return requestJson<SocialAccount[]>(`/api/social-accounts${qs}`);
  },

  upsertSocialAccount(payload: UpsertSocialAccountPayload): Promise<SocialAccount> {
    return requestJson<SocialAccount>('/api/social-accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  inspectSocialToken(payload: {
    platform: 'facebook' | 'threads';
    access_token: string;
  }): Promise<{ externalId: string; accountName: string }> {
    return requestJson<{ externalId: string; accountName: string }>(
      '/api/social-accounts/inspect-token',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  updateSocialAccount(id: string, payload: UpdateSocialAccountPayload): Promise<SocialAccount> {
    return requestJson<SocialAccount>(`/api/social-accounts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteSocialAccount(id: string): Promise<{ deleted: boolean; id: string }> {
    return requestJson<{ deleted: boolean; id: string }>(
      `/api/social-accounts/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      },
    );
  },

  listPostPublications(postId: string): Promise<PostPublication[]> {
    return requestJson<PostPublication[]>(`/api/posts/${encodeURIComponent(postId)}/publications`);
  },

  schedulePostPublication(
    postId: string,
    payload: SchedulePublicationPayload,
  ): Promise<PostPublication> {
    return requestJson<PostPublication>(`/api/posts/${encodeURIComponent(postId)}/publications`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  retryPublication(publicationId: string): Promise<PostPublication> {
    return requestJson<PostPublication>(
      `/api/publications/${encodeURIComponent(publicationId)}/retry`,
      {
        method: 'POST',
      },
    );
  },

  publishPublicationNow(publicationId: string): Promise<PostPublication> {
    return requestJson<PostPublication>(
      `/api/publications/${encodeURIComponent(publicationId)}/publish-now?async=1`,
      {
        method: 'POST',
      },
    );
  },

  deletePublication(publicationId: string): Promise<{ deleted: boolean; id: string }> {
    return requestJson<{ deleted: boolean; id: string }>(
      `/api/publications/${encodeURIComponent(publicationId)}`,
      {
        method: 'DELETE',
      },
    );
  },

  bulkSchedulePublications(
    payload: BulkSchedulePublicationsPayload,
  ): Promise<BulkSchedulePublicationsResponse> {
    return requestJson<BulkSchedulePublicationsResponse>('/api/publications/bulk-schedule', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
