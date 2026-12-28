import type { PostAttachment } from '../types/post';
import { fetchImageViaExtension, isMezonExtensionInstalled } from './extensionBridge';
import { isMezonCdnUrl } from './imageClipboard';

export interface DownloadAllResult {
  succeeded: number;
  failed: number;
}

function resolveUniqueFilename(rawName: string, usedNames: Set<string>, index: number): string {
  const base = rawName.trim() || `attachment-${index + 1}`;
  if (!usedNames.has(base.toLowerCase())) {
    usedNames.add(base.toLowerCase());
    return base;
  }

  const dotIndex = base.lastIndexOf('.');
  const stem = dotIndex > 0 ? base.slice(0, dotIndex) : base;
  const ext = dotIndex > 0 ? base.slice(dotIndex) : '';

  let suffix = 2;
  let candidate = `${stem}-${suffix}${ext}`;
  while (usedNames.has(candidate.toLowerCase())) {
    suffix += 1;
    candidate = `${stem}-${suffix}${ext}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function downloadSingleAttachment(
  attachment: PostAttachment,
  filenameOverride?: string,
): Promise<void> {
  const filename = filenameOverride || attachment.filename || 'attachment';

  if (isMezonExtensionInstalled() && isMezonCdnUrl(attachment.url)) {
    const res = await fetchImageViaExtension(attachment.url, {
      filename,
      mimeType: attachment.mime_type,
    });
    triggerBrowserDownload(res.blob, filename);
    return;
  }

  try {
    const response = await fetch(attachment.url);
    if (!response.ok) {
      throw new Error(`Không thể tải tệp ${filename} (HTTP ${response.status})`);
    }
    const blob = await response.blob();
    triggerBrowserDownload(blob, filename);
  } catch (err) {
    if (err instanceof TypeError) {
      const anchor = document.createElement('a');
      anchor.href = attachment.url;
      anchor.download = filename;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      return;
    }
    throw err;
  }
}

export async function downloadAllAttachments(
  attachments: PostAttachment[],
  onProgress?: (completed: number, total: number) => void,
): Promise<DownloadAllResult> {
  const usedNames = new Set<string>();
  let succeeded = 0;
  let failed = 0;

  for (let index = 0; index < attachments.length; index += 1) {
    const attachment = attachments[index];
    const uniqueFilename = resolveUniqueFilename(attachment.filename, usedNames, index);

    try {
      await downloadSingleAttachment(attachment, uniqueFilename);
      succeeded += 1;
    } catch {
      failed += 1;
    }

    onProgress?.(index + 1, attachments.length);

    if (index < attachments.length - 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
    }
  }

  return { succeeded, failed };
}
