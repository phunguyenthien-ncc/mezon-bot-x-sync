'use strict';

const ALLOWED_MEDIA_HOSTS = new Set(['cdn.mezon.ai', 'cdn.komu.vn']);
const ALLOWED_X_HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com']);
const MAX_X_IMAGES = 10;
const PENDING_TTL_MS = 90_000;
const FETCH_TIMEOUT_MS = 20_000;

/** @type {Map<number, { files: Array<{ base64: string, filename: string, mimeType: string }>, timerId: number }>} */
const pendingByTab = new Map();

function isAllowedMediaUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      ALLOWED_MEDIA_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function isAllowedXIntentUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_X_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

function inferFilenameFromUrl(rawUrl, fallback = 'image.png') {
  try {
    const pathname = new URL(rawUrl).pathname;
    const seg = pathname.split('/').filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg);
  } catch {
    // ignore
  }
  return fallback;
}

async function fetchMediaAsBase64(rawUrl, fallbackFilename, fallbackMimeType) {
  if (!isAllowedMediaUrl(rawUrl)) {
    return {
      ok: false,
      status: 400,
      error: 'Chỉ hỗ trợ tải ảnh trực tiếp từ cdn.mezon.ai hoặc cdn.komu.vn.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(rawUrl, {
      method: 'GET',
      credentials: 'omit',
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: `CDN trả về HTTP ${response.status}`,
      };
    }

    const buffer = await response.arrayBuffer();
    const headerMime = (response.headers.get('content-type') || '').split(';')[0].trim();
    const mimeType =
      headerMime && headerMime !== 'application/octet-stream'
        ? headerMime
        : fallbackMimeType || 'image/png';
    const filename = (fallbackFilename || '').trim() || inferFilenameFromUrl(rawUrl);

    return {
      ok: true,
      status: 200,
      base64: arrayBufferToBase64(buffer),
      mimeType,
      filename,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Không thể tải ảnh từ Mezon CDN.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function clearPendingTab(tabId) {
  const existing = pendingByTab.get(tabId);
  if (existing) {
    clearTimeout(existing.timerId);
    pendingByTab.delete(tabId);
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  clearPendingTab(tabId);
});

async function handlePublishToX(payload) {
  const intentUrl = typeof payload?.intentUrl === 'string' ? payload.intentUrl.trim() : '';
  if (!isAllowedXIntentUrl(intentUrl)) {
    return { ok: false, error: 'URL đích phải thuộc x.com hoặc twitter.com.' };
  }

  const rawImages = Array.isArray(payload?.images) ? payload.images.slice(0, MAX_X_IMAGES) : [];
  const fetchedResults = await Promise.all(
    rawImages.map((img, idx) =>
      fetchMediaAsBase64(
        img?.url || '',
        img?.filename || `image-${idx + 1}.png`,
        img?.mimeType || 'image/png',
      ),
    ),
  );

  const files = [];
  let failedCount = 0;
  let hasAuthError = false;

  for (const res of fetchedResults) {
    if (res.ok && res.base64) {
      files.push({
        base64: res.base64,
        filename: res.filename,
        mimeType: res.mimeType,
      });
    } else {
      failedCount += 1;
      if (res.status === 401 || res.status === 403) {
        hasAuthError = true;
      }
    }
  }

  const tab = await chrome.tabs.create({ url: intentUrl, active: true });
  if (typeof tab.id === 'number' && files.length > 0) {
    clearPendingTab(tab.id);
    const timerId = setTimeout(() => {
      pendingByTab.delete(tab.id);
    }, PENDING_TTL_MS);
    pendingByTab.set(tab.id, { files, timerId });
  }

  return {
    ok: true,
    tabId: tab.id ?? null,
    attachedCount: files.length,
    failedCount,
    hasAuthError,
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const action = message?.action;

  if (action === 'MEZON_X_FETCH_IMAGE') {
    const payload = message?.payload || {};
    fetchMediaAsBase64(payload.url || '', payload.filename, payload.mimeType)
      .then(sendResponse)
      .catch((err) =>
        sendResponse({
          ok: false,
          status: 0,
          error: err instanceof Error ? err.message : 'Lỗi không xác định khi tải ảnh.',
        }),
      );
    return true;
  }

  if (action === 'MEZON_X_PUBLISH_TO_X') {
    handlePublishToX(message?.payload || {})
      .then(sendResponse)
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Không thể mở X và đính kèm ảnh.',
        }),
      );
    return true;
  }

  if (action === 'MEZON_X_COMPOSER_PEEK') {
    const tabId = sender?.tab?.id;
    if (typeof tabId !== 'number') {
      sendResponse({ hasFiles: false, files: [] });
      return false;
    }
    const entry = pendingByTab.get(tabId);
    if (!entry || entry.files.length === 0) {
      sendResponse({ hasFiles: false, files: [] });
      return false;
    }
    sendResponse({ hasFiles: true, files: entry.files });
    return false;
  }

  if (action === 'MEZON_X_COMPOSER_CONSUMED') {
    const tabId = sender?.tab?.id;
    if (typeof tabId === 'number') {
      clearPendingTab(tabId);
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
