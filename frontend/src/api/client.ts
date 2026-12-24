import type {
  BulkDeleteQueuePayload,
  BulkDeleteQueueResponse,
  HealthResponse,
  ListPostsParams,
  Post,
  PostAlarm,
  PostsListResponse,
  UpdatePostPayload,
  UpsertAlarmPayload,
} from '../types/post';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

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

export function buildMediaProxyUrl(
  mediaUrl: string,
  options?: { download?: boolean; filename?: string },
): string {
  const params = new URLSearchParams({ url: mediaUrl });
  if (options?.download) {
    params.set('download', '1');
  }
  if (options?.filename) {
    params.set('filename', options.filename);
  }
  return `${API_BASE}/api/media/proxy?${params.toString()}`;
}

export const apiClient = {
  checkHealth(): Promise<HealthResponse> {
    return requestJson<HealthResponse>('/api/health');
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
    const qs = query.toString();
    return requestJson<PostsListResponse>(`/api/posts${qs ? `?${qs}` : ''}`);
  },

  getPost(id: string): Promise<Post> {
    return requestJson<Post>(`/api/posts/${encodeURIComponent(id)}`);
  },

  updatePost(id: string, payload: UpdatePostPayload): Promise<Post> {
    return requestJson<Post>(`/api/posts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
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
};
