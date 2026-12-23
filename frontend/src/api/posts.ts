import type { Post, PostAlarm, UpdatePostPayload, UpsertAlarmPayload } from '../types/post';
import {
  getMockPostById,
  isMockPostId,
  updateMockPost,
  upsertMockPostAlarm,
} from './mockPosts';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';
const FORCE_MOCK_API = import.meta.env.VITE_USE_MOCK_API === 'true';

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      message?: string | string[];
      formErrors?: string[];
      fieldErrors?: Record<string, string[]>;
    };

    if (typeof body.message === 'string' && body.message.trim()) {
      return body.message;
    }
    if (Array.isArray(body.message) && body.message.length > 0) {
      return body.message.join(', ');
    }
    if (body.fieldErrors) {
      const firstFieldError = Object.values(body.fieldErrors).flat()[0];
      if (firstFieldError) return firstFieldError;
    }
    if (body.formErrors && body.formErrors.length > 0) {
      return body.formErrors.join(', ');
    }
  } catch {
    // Fallback to HTTP status text
  }
  return `Yêu cầu thất bại (${response.status} ${response.statusText})`;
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
    throw new Error(await parseErrorMessage(response));
  }

  return (await response.json()) as T;
}

export async function getPostById(id: string): Promise<Post> {
  if (FORCE_MOCK_API || isMockPostId(id)) {
    return getMockPostById(id);
  }
  return requestJson<Post>(`/api/posts/${encodeURIComponent(id)}`);
}

export async function updatePost(id: string, payload: UpdatePostPayload): Promise<Post> {
  if (FORCE_MOCK_API || isMockPostId(id)) {
    return updateMockPost(id, payload);
  }
  return requestJson<Post>(`/api/posts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function upsertPostAlarm(id: string, payload: UpsertAlarmPayload): Promise<PostAlarm> {
  if (FORCE_MOCK_API || isMockPostId(id)) {
    return upsertMockPostAlarm(id, payload);
  }
  return requestJson<PostAlarm>(`/api/posts/${encodeURIComponent(id)}/alarm`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function buildMediaProxyUrl(sourceUrl: string): string {
  if (sourceUrl.startsWith('data:') || sourceUrl.startsWith('blob:')) {
    return sourceUrl;
  }
  const params = new URLSearchParams({ url: sourceUrl });
  return `${API_BASE}/api/media/proxy?${params.toString()}`;
}
