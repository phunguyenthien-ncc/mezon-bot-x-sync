'use strict';

const ALLOWED_MEDIA_HOSTS = new Set(['cdn.mezon.ai', 'cdn.komu.vn']);
const ALLOWED_X_HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com']);
const X_SUPPORTED_STATIC_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_X_IMAGES = 10;
// X strictly rejects static photos over 5 MB; target <= 4.5 MB to stay safely under limit and keep IPC fast
const X_SAFE_IMAGE_BYTES = Math.floor(4.5 * 1024 * 1024);
const X_MAX_GIF_BYTES = 15 * 1024 * 1024;
const MAX_SOURCE_BYTES = 35 * 1024 * 1024; // 35 MB safety cap to avoid Service Worker OOM
const LARGE_IMAGE_FAST_COMPRESS_BYTES = 8 * 1024 * 1024;
const FETCH_BASE_TIMEOUT_MS = 45_000;
const FETCH_PER_IMAGE_BONUS_MS = 6_000;
const FETCH_MAX_TIMEOUT_MS = 120_000;
const FETCH_CONCURRENCY = 3;
const FETCH_MAX_RETRIES = 1;
const RETRY_BACKOFF_MS = 1_000;
const PENDING_BASE_TTL_MS = 180_000;
const PENDING_PER_IMAGE_TTL_MS = 20_000;
const MAX_PENDING_TABS = 4;
const MAX_CONCURRENT_PUBLISH_JOBS = 2;
const SW_KEEPALIVE_INTERVAL_MS = 20_000;

/** @type {Map<number, { files: Array<{ base64: string, filename: string, mimeType: string, compressed?: boolean }>, failedCount: number, timerId: number }>} */
const pendingByTab = new Map();
/** @type {Set<string>} */
const inFlightPublishKeys = new Set();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function replaceExtension(filename, newExt) {
  const trimmed = (filename || 'image').trim();
  const dotIdx = trimmed.lastIndexOf('.');
  const stem = dotIdx > 0 ? trimmed.slice(0, dotIdx) : trimmed;
  return `${stem}${newExt}`;
}

/**
 * Compress / normalize oversized (>4.5MB) or unsupported-MIME static images for X
 * using createImageBitmap + OffscreenCanvas inside the MV3 Service Worker.
 */
async function optimizeImageForX(buffer, mimeType, filename) {
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerMime === 'image/gif' && buffer.byteLength <= X_MAX_GIF_BYTES) {
    return { buffer, mimeType: 'image/gif', filename, compressed: false };
  }

  const needsOptimization =
    buffer.byteLength > X_SAFE_IMAGE_BYTES || !X_SUPPORTED_STATIC_MIMES.has(lowerMime);
  if (!needsOptimization) {
    return { buffer, mimeType: lowerMime, filename, compressed: false };
  }

  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
    return { buffer, mimeType: lowerMime || 'image/png', filename, compressed: false };
  }

  let bitmap = null;
  try {
    const sourceBlob = new Blob([buffer], { type: lowerMime || 'image/png' });
    bitmap = await createImageBitmap(sourceBlob);

    const allSteps = [
      { maxDim: 4096, quality: 0.9 },
      { maxDim: 2560, quality: 0.85 },
      { maxDim: 2048, quality: 0.78 },
      { maxDim: 1600, quality: 0.7 },
      { maxDim: 1280, quality: 0.62 },
    ];
    // Skip expensive 4096px pass for very large (>8MB) source files
    const steps =
      buffer.byteLength > LARGE_IMAGE_FAST_COMPRESS_BYTES ? allSteps.slice(1) : allSteps;

    let bestBlob = null;
    for (const step of steps) {
      const scale = Math.min(1, step.maxDim / Math.max(bitmap.width, bitmap.height));
      const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
      const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

      const canvas = new OffscreenCanvas(targetWidth, targetHeight);
      const ctx = canvas.getContext('2d');
      if (!ctx) break;

      // Fill white background before JPEG encoding in case source PNG/WebP has transparency
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

      const candidate = await canvas.convertToBlob({
        type: 'image/jpeg',
        quality: step.quality,
      });
      bestBlob = candidate;
      if (candidate.size <= X_SAFE_IMAGE_BYTES) {
        break;
      }
    }

    if (bestBlob && (bestBlob.size < buffer.byteLength || !X_SUPPORTED_STATIC_MIMES.has(lowerMime))) {
      const optimizedBuffer = await bestBlob.arrayBuffer();
      return {
        buffer: optimizedBuffer,
        mimeType: 'image/jpeg',
        filename: replaceExtension(filename, '.jpg'),
        compressed: true,
      };
    }
  } catch (err) {
    console.warn('[Mezon → X Sync Extension] Image optimization fallback to original:', err);
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }

  return { buffer, mimeType: lowerMime || 'image/png', filename, compressed: false };
}

function computePerImageTimeoutMs(totalImages) {
  const count = Math.max(1, Number(totalImages) || 1);
  return Math.min(FETCH_MAX_TIMEOUT_MS, FETCH_BASE_TIMEOUT_MS + count * FETCH_PER_IMAGE_BONUS_MS);
}

function computePendingTtlMs(fileCount) {
  const count = Math.max(1, Number(fileCount) || 1);
  return PENDING_BASE_TTL_MS + count * PENDING_PER_IMAGE_TTL_MS;
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

async function fetchMediaAsBase64(rawUrl, fallbackFilename, fallbackMimeType, options = {}) {
  if (!isAllowedMediaUrl(rawUrl)) {
    return {
      ok: false,
      status: 400,
      error: 'Chỉ hỗ trợ tải ảnh trực tiếp từ cdn.mezon.ai hoặc cdn.komu.vn.',
    };
  }

  const baseTimeoutMs = options.timeoutMs || FETCH_BASE_TIMEOUT_MS;
  const maxRetries = typeof options.retries === 'number' ? options.retries : FETCH_MAX_RETRIES;
  const deadlineAt = typeof options.deadlineAt === 'number' ? options.deadlineAt : null;

  let lastResult = {
    ok: false,
    status: 0,
    error: 'Không thể tải ảnh từ Mezon CDN.',
  };

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let effectiveTimeoutMs = baseTimeoutMs;
    if (deadlineAt !== null) {
      const remaining = deadlineAt - Date.now();
      if (remaining < 2_500) {
        return {
          ok: false,
          status: 0,
          error: 'Đã chạm giới hạn thời gian tổng của phiên tải ảnh.',
        };
      }
      effectiveTimeoutMs = Math.min(baseTimeoutMs, remaining);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), effectiveTimeoutMs);

    try {
      const response = await fetch(rawUrl, {
        method: 'GET',
        credentials: 'omit',
        signal: controller.signal,
      });

      if (!response.ok) {
        lastResult = {
          ok: false,
          status: response.status,
          error: `CDN trả về HTTP ${response.status}`,
        };
        // Only retry transient 5xx/429 responses; do not retry 401/403/404
        if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
          if (deadlineAt === null || deadlineAt - Date.now() > RETRY_BACKOFF_MS + 4_000) {
            await sleep(RETRY_BACKOFF_MS);
            continue;
          }
        }
        return lastResult;
      }

      const declaredLength = Number(response.headers.get('content-length') || '0');
      if (Number.isFinite(declaredLength) && declaredLength > MAX_SOURCE_BYTES) {
        return {
          ok: false,
          status: 413,
          error: `Ảnh vượt quá giới hạn ${Math.round(MAX_SOURCE_BYTES / (1024 * 1024))}MB.`,
        };
      }

      const rawBuffer = await response.arrayBuffer();
      if (rawBuffer.byteLength > MAX_SOURCE_BYTES) {
        return {
          ok: false,
          status: 413,
          error: `Ảnh vượt quá giới hạn ${Math.round(MAX_SOURCE_BYTES / (1024 * 1024))}MB.`,
        };
      }

      const headerMime = (response.headers.get('content-type') || '').split(';')[0].trim();
      const initialMime =
        headerMime && headerMime !== 'application/octet-stream'
          ? headerMime
          : fallbackMimeType || 'image/png';
      const initialFilename = (fallbackFilename || '').trim() || inferFilenameFromUrl(rawUrl);

      const prepared = options.optimizeForX
        ? await optimizeImageForX(rawBuffer, initialMime, initialFilename)
        : { buffer: rawBuffer, mimeType: initialMime, filename: initialFilename, compressed: false };

      return {
        ok: true,
        status: 200,
        base64: arrayBufferToBase64(prepared.buffer),
        mimeType: prepared.mimeType,
        filename: prepared.filename,
        compressed: prepared.compressed,
      };
    } catch (err) {
      const isAbort = err && err.name === 'AbortError';
      lastResult = {
        ok: false,
        status: 0,
        error: isAbort
          ? `Quá thời gian tải ảnh (${Math.round(effectiveTimeoutMs / 1000)}s).`
          : err instanceof Error
            ? err.message
            : 'Không thể tải ảnh từ Mezon CDN.',
      };
      if (attempt < maxRetries) {
        if (deadlineAt === null || deadlineAt - Date.now() > RETRY_BACKOFF_MS + 4_000) {
          await sleep(RETRY_BACKOFF_MS);
          continue;
        }
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  return lastResult;
}

function clearPendingTab(tabId) {
  const existing = pendingByTab.get(tabId);
  if (existing) {
    clearTimeout(existing.timerId);
    pendingByTab.delete(tabId);
  }
}

function enforcePendingTabsCap() {
  while (pendingByTab.size >= MAX_PENDING_TABS) {
    const oldestTabId = pendingByTab.keys().next().value;
    if (oldestTabId === undefined) break;
    clearPendingTab(oldestTabId);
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

  if (inFlightPublishKeys.has(intentUrl)) {
    return { ok: false, error: 'Đang tải ảnh và mở X cho bài viết này, vui lòng đợi hoàn tất.' };
  }
  if (inFlightPublishKeys.size >= MAX_CONCURRENT_PUBLISH_JOBS) {
    return { ok: false, error: 'Extension đang xử lý quá nhiều phiên đăng cùng lúc, vui lòng đợi vài giây.' };
  }

  const rawImages = Array.isArray(payload?.images) ? payload.images.slice(0, MAX_X_IMAGES) : [];
  const perImageTimeoutMs = computePerImageTimeoutMs(rawImages.length);
  const requestedBudgetMs = Number(payload?.budgetMs);
  const batchBudgetMs =
    Number.isFinite(requestedBudgetMs) && requestedBudgetMs >= 15_000
      ? Math.min(290_000, requestedBudgetMs)
      : Math.min(290_000, Math.max(40_000, 25_000 + rawImages.length * 18_000));
  const deadlineAt = Date.now() + batchBudgetMs;

  inFlightPublishKeys.add(intentUrl);

  // Keep MV3 Service Worker awake while downloading/compressing large batches of images
  const keepAliveTimer = setInterval(() => {
    chrome.runtime.getPlatformInfo(() => undefined);
  }, SW_KEEPALIVE_INTERVAL_MS);

  let fetchedResults = [];
  try {
    fetchedResults = await runWithConcurrency(
      rawImages,
      FETCH_CONCURRENCY,
      (img, idx) =>
        fetchMediaAsBase64(
          img?.url || '',
          img?.filename || `image-${idx + 1}.png`,
          img?.mimeType || 'image/png',
          {
            optimizeForX: true,
            timeoutMs: perImageTimeoutMs,
            retries: FETCH_MAX_RETRIES,
            deadlineAt,
          },
        ),
    );
  } finally {
    clearInterval(keepAliveTimer);
    inFlightPublishKeys.delete(intentUrl);
  }

  const files = [];
  let failedCount = 0;
  let hasAuthError = false;

  for (const res of fetchedResults) {
    if (res && res.ok && res.base64) {
      files.push({
        base64: res.base64,
        filename: res.filename,
        mimeType: res.mimeType,
        compressed: Boolean(res.compressed),
      });
    } else {
      failedCount += 1;
      if (res && (res.status === 401 || res.status === 403)) {
        hasAuthError = true;
      }
    }
  }

  const tab = await chrome.tabs.create({ url: intentUrl, active: true });
  if (typeof tab.id === 'number' && files.length > 0) {
    clearPendingTab(tab.id);
    enforcePendingTabsCap();
    const pendingTtlMs = computePendingTtlMs(files.length);
    const timerId = setTimeout(() => {
      pendingByTab.delete(tab.id);
    }, pendingTtlMs);
    pendingByTab.set(tab.id, { files, failedCount, timerId });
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
    fetchMediaAsBase64(payload.url || '', payload.filename, payload.mimeType, {
      optimizeForX: false,
    })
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

  if (action === 'MEZON_X_COMPOSER_META') {
    const tabId = sender?.tab?.id;
    if (typeof tabId !== 'number') {
      sendResponse({ hasFiles: false, count: 0, failedCount: 0 });
      return false;
    }
    const entry = pendingByTab.get(tabId);
    if (!entry || entry.files.length === 0) {
      sendResponse({ hasFiles: false, count: 0, failedCount: 0 });
      return false;
    }
    sendResponse({
      hasFiles: true,
      count: entry.files.length,
      failedCount: entry.failedCount,
    });
    return false;
  }

  if (action === 'MEZON_X_COMPOSER_GET_FILE') {
    const tabId = sender?.tab?.id;
    const index = Number(message?.index);
    const entry = typeof tabId === 'number' ? pendingByTab.get(tabId) : null;
    const file =
      entry && Number.isInteger(index) && index >= 0 && index < entry.files.length
        ? entry.files[index]
        : null;
    if (!file) {
      sendResponse({ ok: false, error: 'Không tìm thấy ảnh chờ đính kèm.' });
      return false;
    }
    sendResponse({ ok: true, file });
    return false;
  }

  // Backward-compatible peek if older content script requests it
  if (action === 'MEZON_X_COMPOSER_PEEK') {
    const tabId = sender?.tab?.id;
    const entry = typeof tabId === 'number' ? pendingByTab.get(tabId) : null;
    sendResponse({
      hasFiles: Boolean(entry && entry.files.length > 0),
      files: entry ? entry.files : [],
    });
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
