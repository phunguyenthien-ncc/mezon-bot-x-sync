import type { PostAttachment } from '../types/post';
import {
  ExtensionFetchError,
  fetchImageViaExtension,
  isMezonExtensionInstalled,
} from './extensionBridge';

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i;
const MEZON_CDN_HOSTS = new Set(['cdn.mezon.ai', 'cdn.komu.vn']);

export interface CopyImageOptions {
  imgElement?: HTMLImageElement | null;
  fetchImpl?: typeof fetch;
  refreshUrl?: () => Promise<string | null>;
  useExtension?: boolean;
  filename?: string;
  mimeType?: string;
}

export interface DownloadAttachmentOptions {
  fetchImpl?: typeof fetch;
  refreshUrl?: () => Promise<string | null>;
  useExtension?: boolean;
}

function stripQueryAndHash(raw: string): string {
  return raw.split(/[?#]/, 1)[0] ?? raw;
}

export function isMezonCdnUrl(rawUrl: string): boolean {
  try {
    return MEZON_CDN_HOSTS.has(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isImageAttachment(attachment: PostAttachment): boolean {
  if (attachment.mime_type?.toLowerCase().startsWith('image/')) {
    return true;
  }
  const candidate = stripQueryAndHash(attachment.filename || attachment.url || '');
  return IMAGE_EXT_REGEX.test(candidate);
}

export function isClipboardImageSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function' &&
    typeof ClipboardItem !== 'undefined' &&
    (typeof window === 'undefined' || window.isSecureContext !== false)
  );
}

export function convertImageElementToPng(img: HTMLImageElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        reject(new Error('Ảnh chưa tải xong để sao chép.'));
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Trình duyệt không hỗ trợ Canvas 2D để chuyển đổi PNG.'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      canvas.toBlob(
        (pngBlob) => {
          if (!pngBlob) {
            reject(new Error('Không thể chuyển đổi ảnh sang định dạng PNG.'));
            return;
          }
          resolve(pngBlob);
        },
        'image/png',
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Lỗi khi xử lý ảnh trên Canvas.'));
    }
  });
}

export function convertBlobToPng(blob: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      convertImageElementToPng(img)
        .then((pngBlob) => {
          URL.revokeObjectURL(objectUrl);
          resolve(pngBlob);
        })
        .catch((err: unknown) => {
          URL.revokeObjectURL(objectUrl);
          reject(err instanceof Error ? err : new Error('Lỗi khi xử lý ảnh trên Canvas.'));
        });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể tải ảnh để chuyển đổi PNG.'));
    };

    img.src = objectUrl;
  });
}

async function fetchDirectResponse(
  sourceUrl: string,
  fetchImpl: typeof fetch,
  refreshUrl?: () => Promise<string | null>,
): Promise<Response> {
  const attempt = async (targetUrl: string): Promise<Response> => {
    try {
      return await fetchImpl(targetUrl, {
        mode: 'cors',
        cache: 'no-cache',
      });
    } catch {
      throw new Error(
        'Không thể tải ảnh trực tiếp từ CDN (lỗi mạng hoặc CORS). Bạn có thể chuột phải vào ảnh → chọn Copy image.',
      );
    }
  };

  let response = await attempt(sourceUrl);
  if ((response.status === 401 || response.status === 403) && refreshUrl) {
    const refreshedUrl = await refreshUrl().catch(() => null);
    if (refreshedUrl && refreshedUrl !== sourceUrl) {
      response = await attempt(refreshedUrl);
    }
  }
  return response;
}

async function fetchViaExtensionWithRetry(
  sourceUrl: string,
  options: { filename?: string; mimeType?: string; refreshUrl?: () => Promise<string | null> },
): Promise<Blob> {
  try {
    const res = await fetchImageViaExtension(sourceUrl, {
      filename: options.filename,
      mimeType: options.mimeType,
    });
    return res.blob;
  } catch (err) {
    if (
      err instanceof ExtensionFetchError &&
      (err.status === 401 || err.status === 403) &&
      options.refreshUrl
    ) {
      const refreshed = await options.refreshUrl().catch(() => null);
      if (refreshed && refreshed !== sourceUrl) {
        const retryRes = await fetchImageViaExtension(refreshed, {
          filename: options.filename,
          mimeType: options.mimeType,
        });
        return retryRes.blob;
      }
    }
    throw err;
  }
}

async function resolvePngBlobForCopy(
  sourceUrl: string,
  options: CopyImageOptions,
): Promise<Blob> {
  const { imgElement, fetchImpl = fetch, refreshUrl, useExtension, filename, mimeType } = options;

  // Extension path: bypasses cdn.mezon.ai CORS without server proxy
  if (useExtension && isMezonExtensionInstalled() && isMezonCdnUrl(sourceUrl)) {
    const rawBlob = await fetchViaExtensionWithRetry(sourceUrl, {
      filename,
      mimeType,
      refreshUrl,
    });
    return rawBlob.type === 'image/png' ? rawBlob : await convertBlobToPng(rawBlob);
  }

  // Fast path: reuse already-loaded <img> in memory (0 extra network requests)
  if (imgElement && imgElement.complete && imgElement.naturalWidth > 0) {
    try {
      return await convertImageElementToPng(imgElement);
    } catch {
      // Fall back to direct CDN fetch if canvas is tainted or unreadable
    }
  }

  const response = await fetchDirectResponse(sourceUrl, fetchImpl, refreshUrl);
  if (!response.ok) {
    throw new Error(
      `Không thể tải ảnh từ CDN (HTTP ${response.status}). Bạn có thể chuột phải vào ảnh → chọn Copy image.`,
    );
  }

  const rawBlob = await response.blob();
  return rawBlob.type === 'image/png' ? rawBlob : await convertBlobToPng(rawBlob);
}

async function getClipboardPermissionState(): Promise<PermissionState | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return null;
    }
    const status = await navigator.permissions.query({
      name: 'clipboard-write' as PermissionName,
    });
    return status.state;
  } catch {
    return null;
  }
}

export async function copyImageToClipboard(
  sourceUrl: string,
  optionsOrFetch: CopyImageOptions | typeof fetch = {},
): Promise<void> {
  if (!isClipboardImageSupported()) {
    throw new Error(
      'Trình duyệt hoặc kết nối HTTP hiện tại không hỗ trợ copy ảnh 1-click. Hãy chuột phải vào ảnh → chọn Copy image.',
    );
  }

  const options: CopyImageOptions =
    typeof optionsOrFetch === 'function' ? { fetchImpl: optionsOrFetch } : optionsOrFetch;

  let resolveError: unknown = null;
  const pngBlobPromise = resolvePngBlobForCopy(sourceUrl, options).catch((err: unknown) => {
    resolveError = err;
    throw err;
  });
  // Prevent unhandled rejection warning if ClipboardItem constructor throws synchronously
  pngBlobPromise.catch(() => undefined);

  try {
    // Pass Promise<Blob> directly into ClipboardItem synchronously inside the click gesture
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': pngBlobPromise,
      }),
    ]);
    return;
  } catch (err) {
    if (resolveError) {
      throw resolveError instanceof Error
        ? resolveError
        : new Error('Không thể tải ảnh từ CDN để sao chép.');
    }

    const errName = (err as { name?: string } | null)?.name;
    if (errName === 'NotAllowedError') {
      const permState = await getClipboardPermissionState();
      if (permState === 'denied') {
        throw new Error(
          'Quyền Clipboard đang bị chặn. Hãy bấm biểu tượng cài đặt bên trái thanh địa chỉ → Cho phép Clipboard, hoặc chuột phải vào ảnh → Copy image.',
        );
      }
      throw new Error(
        'Trình duyệt từ chối ghi Clipboard. Hãy cấp quyền Clipboard khi được hỏi, hoặc chuột phải vào ảnh → Copy image.',
      );
    }

    // Fallback for older environments where ClipboardItem does not accept Promise<Blob>
    const pngBlob = await pngBlobPromise;
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': pngBlob,
      }),
    ]);
  }
}

export async function downloadAttachment(
  attachment: PostAttachment,
  optionsOrFetch: DownloadAttachmentOptions | typeof fetch = {},
): Promise<void> {
  const options: DownloadAttachmentOptions =
    typeof optionsOrFetch === 'function' ? { fetchImpl: optionsOrFetch } : optionsOrFetch;
  const fetchImpl = options.fetchImpl ?? fetch;
  const filename = attachment.filename?.trim() || 'attachment';

  const triggerBlobDownload = (blob: Blob) => {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
  };

  if (options.useExtension && isMezonExtensionInstalled() && isMezonCdnUrl(attachment.url)) {
    const blob = await fetchViaExtensionWithRetry(attachment.url, {
      filename,
      mimeType: attachment.mime_type,
      refreshUrl: options.refreshUrl,
    });
    triggerBlobDownload(blob);
    return;
  }

  try {
    let response = await fetchImpl(attachment.url);
    if ((response.status === 401 || response.status === 403) && options.refreshUrl) {
      const refreshedUrl = await options.refreshUrl().catch(() => null);
      if (refreshedUrl && refreshedUrl !== attachment.url) {
        response = await fetchImpl(refreshedUrl);
      }
    }

    if (!response.ok) {
      throw new Error(`Không thể tải tệp ${filename} (${response.status}).`);
    }

    const blob = await response.blob();
    triggerBlobDownload(blob);
  } catch (err) {
    // If direct fetch is blocked by CORS (e.g. cdn.mezon.ai without Access-Control-Allow-Origin),
    // fall back to opening the signed CDN URL directly so the user can save without a server proxy.
    if (err instanceof TypeError) {
      const link = document.createElement('a');
      link.href = attachment.url;
      link.download = filename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    throw err;
  }
}
