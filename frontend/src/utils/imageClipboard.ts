import { buildMediaProxyUrl } from '../api/client';
import type { PostAttachment } from '../types/post';

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i;

function stripQueryAndHash(raw: string): string {
  return raw.split(/[?#]/, 1)[0] ?? raw;
}

export function isImageAttachment(attachment: PostAttachment): boolean {
  if (attachment.mime_type?.toLowerCase().startsWith('image/')) {
    return true;
  }
  const candidate = stripQueryAndHash(attachment.filename || attachment.url || '');
  return IMAGE_EXT_REGEX.test(candidate);
}

export function convertBlobToPng(blob: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Trình duyệt không hỗ trợ Canvas 2D để chuyển đổi PNG.'));
          return;
        }
        ctx.drawImage(img, 0, 0);
        canvas.toBlob(
          (pngBlob) => {
            URL.revokeObjectURL(objectUrl);
            if (!pngBlob) {
              reject(new Error('Không thể chuyển đổi ảnh sang định dạng PNG.'));
              return;
            }
            resolve(pngBlob);
          },
          'image/png',
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err instanceof Error ? err : new Error('Lỗi khi xử lý ảnh trên Canvas.'));
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể tải ảnh để chuyển đổi PNG.'));
    };

    img.src = objectUrl;
  });
}

export async function copyImageToClipboard(
  sourceUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new Error('Trình duyệt hiện tại không hỗ trợ copy ảnh trực tiếp vào Clipboard.');
  }

  const proxyUrl = buildMediaProxyUrl(sourceUrl);
  const response = await fetchImpl(proxyUrl);
  if (!response.ok) {
    throw new Error(`Không thể tải ảnh qua proxy (${response.status}).`);
  }

  const rawBlob = await response.blob();
  const pngBlob = rawBlob.type === 'image/png' ? rawBlob : await convertBlobToPng(rawBlob);

  await navigator.clipboard.write([
    new ClipboardItem({
      'image/png': pngBlob,
    }),
  ]);
}

export async function downloadAttachment(
  attachment: PostAttachment,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const proxyUrl = buildMediaProxyUrl(attachment.url);
  const filename = attachment.filename?.trim() || 'attachment';

  const response = await fetchImpl(proxyUrl);
  if (!response.ok) {
    throw new Error(`Không thể tải tệp ${filename} (${response.status}).`);
  }

  const blob = await response.blob();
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
}
