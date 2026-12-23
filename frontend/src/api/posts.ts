import type {
  Post,
  PostAlarm,
  PostsListResponse,
  UpdatePostPayload,
  UpsertAlarmPayload,
} from '../types/post';

export interface MezonUserOption {
  id: string;
  name: string;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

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

export function getPostById(id: string): Promise<Post> {
  return requestJson<Post>(`/api/posts/${encodeURIComponent(id)}`);
}

export function updatePost(id: string, payload: UpdatePostPayload): Promise<Post> {
  return requestJson<Post>(`/api/posts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function upsertPostAlarm(id: string, payload: UpsertAlarmPayload): Promise<PostAlarm> {
  return requestJson<PostAlarm>(`/api/posts/${encodeURIComponent(id)}/alarm`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function buildMediaProxyUrl(sourceUrl: string): string {
  const params = new URLSearchParams({ url: sourceUrl });
  return `${API_BASE}/api/media/proxy?${params.toString()}`;
}

export async function getKnownMezonUsers(): Promise<MezonUserOption[]> {
  try {
    const res = await requestJson<PostsListResponse>('/api/posts?limit=100');
    const byId = new Map<string, string>();
    for (const item of res.items ?? []) {
      if (item.authorMezonId && !byId.has(item.authorMezonId)) {
        byId.set(item.authorMezonId, item.authorName || item.authorMezonId);
      }
    }
    return Array.from(byId.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  } catch {
    return [];
  }
}
