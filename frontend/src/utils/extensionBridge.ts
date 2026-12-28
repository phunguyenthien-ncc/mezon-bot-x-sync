import { useEffect, useState } from 'react';

const EXT_CHANNEL = 'MEZON_X_SYNC_EXT';
const DEFAULT_TIMEOUT_MS = 25_000;

interface ExtensionRawResponse {
  channel?: string;
  direction?: string;
  requestId?: string;
  ok?: boolean;
  status?: number;
  error?: string;
  version?: string;
  base64?: string;
  mimeType?: string;
  filename?: string;
  tabId?: number | null;
  attachedCount?: number;
  failedCount?: number;
  hasAuthError?: boolean;
}

export class ExtensionFetchError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ExtensionFetchError';
  }
}

export class ExtensionTimeoutError extends Error {
  constructor(message = 'Extension phản hồi quá chậm (timeout).') {
    super(message);
    this.name = 'ExtensionTimeoutError';
  }
}

export interface ExtensionPublishImage {
  url: string;
  filename: string;
  mimeType: string;
}

export interface ExtensionPublishResult {
  tabId: number | null;
  attachedCount: number;
  failedCount: number;
  hasAuthError: boolean;
}

export function isMezonExtensionInstalled(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement?.dataset?.mezonXExt === '1';
}

export function useMezonExtension(): boolean {
  const [installed, setInstalled] = useState<boolean>(() => isMezonExtensionInstalled());

  useEffect(() => {
    if (isMezonExtensionInstalled()) {
      setInstalled(true);
    }

    const onReady = () => setInstalled(true);
    window.addEventListener('mezon-x-ext-ready', onReady);
    return () => {
      window.removeEventListener('mezon-x-ext-ready', onReady);
    };
  }, []);

  return installed;
}

function sendExtensionMessage(
  action: string,
  payload?: Record<string, unknown>,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<ExtensionRawResponse> {
  if (typeof window === 'undefined' || !isMezonExtensionInstalled()) {
    return Promise.reject(new Error('Chưa cài đặt Mezon → X Sync Extension.'));
  }

  return new Promise<ExtensionRawResponse>((resolve, reject) => {
    const requestId = `mx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };

    const timer = window.setTimeout(() => {
      cleanup();
      reject(new ExtensionTimeoutError('Extension phản hồi quá chậm (timeout).'));
    }, timeoutMs);

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as ExtensionRawResponse | undefined;
      if (
        !data ||
        data.channel !== EXT_CHANNEL ||
        data.direction !== 'ext-to-page' ||
        data.requestId !== requestId
      ) {
        return;
      }
      cleanup();
      resolve(data);
    };

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        channel: EXT_CHANNEL,
        direction: 'page-to-ext',
        requestId,
        action,
        payload,
      },
      window.location.origin,
    );
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'image/png' });
}

export async function fetchImageViaExtension(
  url: string,
  meta?: { filename?: string; mimeType?: string },
): Promise<{ blob: Blob; filename: string; mimeType: string }> {
  const response = await sendExtensionMessage('MEZON_X_FETCH_IMAGE', {
    url,
    filename: meta?.filename,
    mimeType: meta?.mimeType,
  });

  if (!response.ok || !response.base64) {
    throw new ExtensionFetchError(
      response.error || 'Extension không tải được ảnh từ Mezon CDN.',
      response.status ?? 0,
    );
  }

  const mimeType = response.mimeType || meta?.mimeType || 'image/png';
  return {
    blob: base64ToBlob(response.base64, mimeType),
    filename: response.filename || meta?.filename || 'image.png',
    mimeType,
  };
}

export function computePublishTimeoutMs(imageCount: number): number {
  const count = Math.max(0, imageCount);
  // Base 30s + 20s per image, clamped between 45s and 5 minutes
  return Math.min(300_000, Math.max(45_000, 30_000 + count * 20_000));
}

export async function publishToXViaExtension(payload: {
  intentUrl: string;
  images: ExtensionPublishImage[];
}): Promise<ExtensionPublishResult> {
  const timeoutMs = computePublishTimeoutMs(payload.images.length);
  // Reserve 8s headroom so background.js finishes and replies before frontend times out
  const budgetMs = Math.max(20_000, timeoutMs - 8_000);
  const response = await sendExtensionMessage(
    'MEZON_X_PUBLISH_TO_X',
    { ...payload, budgetMs },
    timeoutMs,
  );
  if (!response.ok) {
    throw new Error(response.error || 'Extension không thể mở X và đính kèm ảnh.');
  }
  return {
    tabId: response.tabId ?? null,
    attachedCount: response.attachedCount ?? 0,
    failedCount: response.failedCount ?? 0,
    hasAuthError: Boolean(response.hasAuthError),
  };
}
