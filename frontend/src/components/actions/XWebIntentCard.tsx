import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Send,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiClient } from '../../api/client';
import type { PostAttachment } from '../../types/post';
import {
  ExtensionTimeoutError,
  publishToXViaExtension,
  useMezonExtension,
} from '../../utils/extensionBridge';
import { isImageAttachment, isMezonCdnUrl } from '../../utils/imageClipboard';
import {
  buildXWebIntentUrl,
  countTotalXCharacters,
  openXWebIntent,
  X_MAX_CHAR_COUNT,
} from '../../utils/xWebIntent';
import { isValidHttpUrl } from '../preview/UrlAttachmentBox';

interface XWebIntentCardProps {
  text: string;
  includeUrl: boolean;
  customUrl: string;
  includeClanInvite?: boolean;
  clanInviteUrl?: string;
  clanInvitePrefix?: string;
  attachmentCount: number;
  attachments?: PostAttachment[];
  mezonChannelId?: string;
  isDuplicate?: boolean;
  onOpened?: (url: string, meta?: { autoAttachedCount?: number; failedCount?: number }) => void;
}

export function XWebIntentCard({
  text,
  includeUrl,
  customUrl,
  includeClanInvite = false,
  clanInviteUrl = '',
  clanInvitePrefix = '',
  attachmentCount,
  attachments = [],
  mezonChannelId,
  isDuplicate = false,
  onOpened,
}: XWebIntentCardProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [publishingWithExt, setPublishingWithExt] = useState(false);
  const hasExtension = useMezonExtension();

  const attachableImages = useMemo(
    () =>
      attachments
        .filter((att) => isImageAttachment(att) && isMezonCdnUrl(att.url))
        .slice(0, 10),
    [attachments],
  );
  const useExtensionAutoAttach = hasExtension && attachableImages.length > 0;

  const trimmedText = text.trim();
  const trimmedUrl = customUrl.trim();
  const trimmedClanInviteUrl = clanInviteUrl.trim();
  const clanInviteMissing = includeClanInvite && trimmedClanInviteUrl.length === 0;
  const clanInviteInvalid =
    includeClanInvite && trimmedClanInviteUrl.length > 0 && !isValidHttpUrl(trimmedClanInviteUrl);
  const effectiveIncludeClanInvite =
    includeClanInvite && !clanInviteMissing && !clanInviteInvalid;

  const totalChars = countTotalXCharacters({
    text,
    includeUrl,
    customUrl,
    includeClanInvite: effectiveIncludeClanInvite,
    clanInviteUrl: trimmedClanInviteUrl,
    clanInvitePrefix,
  });
  const isOverLimit = totalChars > X_MAX_CHAR_COUNT;
  const urlInvalid = includeUrl && trimmedUrl.length > 0 && !isValidHttpUrl(trimmedUrl);

  const intentUrl = buildXWebIntentUrl({
    text,
    includeUrl: includeUrl && !urlInvalid,
    customUrl,
    includeClanInvite: effectiveIncludeClanInvite,
    clanInviteUrl: trimmedClanInviteUrl,
    clanInvitePrefix,
  });

  const canPublish =
    (trimmedText.length > 0 ||
      (includeUrl && trimmedUrl.length > 0) ||
      effectiveIncludeClanInvite ||
      useExtensionAutoAttach) &&
    !urlInvalid &&
    !clanInviteMissing &&
    !clanInviteInvalid &&
    !isOverLimit;

  const handlePublish = async () => {
    if (!canPublish || publishingWithExt) return;

    if (useExtensionAutoAttach) {
      setPublishingWithExt(true);
      try {
        let imagesPayload = attachableImages.map((att) => ({
          url: att.url,
          filename: att.filename || 'image.png',
          mimeType: att.mime_type || 'image/png',
        }));

        let result = await publishToXViaExtension({
          intentUrl,
          images: imagesPayload,
        });

        // If tab stayed open long enough for signatures to expire, refresh once and retry
        if (result.hasAuthError && result.attachedCount === 0) {
          const refreshed = await Promise.all(
            imagesPayload.map(async (img) => {
              try {
                const signed = await apiClient.signMediaUrl(img.url, {
                  channelId: mezonChannelId,
                  refresh: true,
                });
                return signed.signed && signed.url ? { ...img, url: signed.url } : img;
              } catch {
                return img;
              }
            }),
          );
          imagesPayload = refreshed;
          result = await publishToXViaExtension({
            intentUrl,
            images: imagesPayload,
          });
        }

        onOpened?.(intentUrl, {
          autoAttachedCount: result.attachedCount,
          failedCount: result.failedCount,
        });
        return;
      } catch (err) {
        // On timeout or concurrent-lock error, avoid opening a duplicate second X tab
        if (err instanceof ExtensionTimeoutError) {
          onOpened?.(intentUrl, { autoAttachedCount: 0, failedCount: attachableImages.length });
          return;
        }
        // Gracefully fall back to standard X Web Intent on immediate extension bridge failure
      } finally {
        setPublishingWithExt(false);
      }
    }

    const openedUrl = openXWebIntent({
      text,
      includeUrl: includeUrl && !urlInvalid,
      customUrl,
      includeClanInvite: effectiveIncludeClanInvite,
      clanInviteUrl: trimmedClanInviteUrl,
      clanInvitePrefix,
    });
    onOpened?.(openedUrl);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(intentUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const issues: Array<{ type: 'err' | 'warn'; text: string }> = [];
  if (
    !trimmedText &&
    !(includeUrl && trimmedUrl) &&
    !effectiveIncludeClanInvite &&
    !useExtensionAutoAttach
  ) {
    issues.push({ type: 'err', text: 'Chưa có nội dung hoặc URL để đăng.' });
  }
  if (clanInviteMissing) {
    issues.push({
      type: 'err',
      text: 'Chưa nhập link mời tham gia clan (hãy nhập link hoặc bỏ tích đính kèm link clan).',
    });
  }
  if (clanInviteInvalid) {
    issues.push({ type: 'err', text: 'Link mời clan chưa đúng định dạng http(s)://.' });
  }
  if (isOverLimit) {
    issues.push({
      type: 'err',
      text: `Nội dung + link vượt quá ${X_MAX_CHAR_COUNT} ký tự (${totalChars}/${X_MAX_CHAR_COUNT}).`,
    });
  }
  if (urlInvalid) {
    issues.push({ type: 'err', text: 'URL đính kèm chưa đúng định dạng http(s)://.' });
  }
  if (isDuplicate) {
    issues.push({ type: 'warn', text: 'Bài viết có dấu hiệu nghi trùng lặp nội dung.' });
  }

  return (
    <section className="card">
      <button
        type="button"
        className="btn btn-accent btn-full"
        onClick={() => void handlePublish()}
        disabled={!canPublish || publishingWithExt}
      >
        {publishingWithExt ? (
          <>
            <Loader2 size={15} className="spin" />
            Đang tải ảnh & mở X...
          </>
        ) : useExtensionAutoAttach ? (
          <>
            <Sparkles size={15} />
            Mở X & tự gắn {attachableImages.length} ảnh
            <ExternalLink size={13} />
          </>
        ) : (
          <>
            <Send size={15} />
            Tiếp tục đăng trên X
            <ExternalLink size={13} />
          </>
        )}
      </button>

      {issues.length > 0 && (
        <div className="readiness-list" style={{ marginTop: 10, marginBottom: 0 }}>
          {issues.map((item, idx) => (
            <div key={idx} className={`readiness-row ${item.type}`}>
              {item.type === 'err' ? <AlertCircle size={13} /> : <AlertTriangle size={13} />}
              <span>{item.text}</span>
            </div>
          ))}
        </div>
      )}

      <p className="text-muted" style={{ margin: '10px 0 0', fontSize: 12, lineHeight: 1.5 }}>
        {useExtensionAutoAttach
          ? `Extension đã sẵn sàng — bấm nút trên sẽ mở X và tự đính kèm ${attachableImages.length} ảnh. Sau khi bấm Post trên X, hãy xác nhận đã đăng bên dưới.`
          : attachmentCount > 0
            ? `Có ${attachmentCount} tệp đính kèm — chuột phải vào ảnh chọn Copy image và dán (Ctrl+V) vào khung soạn X, sau đó xác nhận đã đăng bên dưới.`
            : 'Mở X không tự đánh dấu đã đăng — hãy xác nhận bên dưới sau khi bấm Post.'}
      </p>

      <details className="intent-details">
        <summary>Xem đường dẫn đăng bài</summary>
        <div className="intent-url-box">
          <code className="intent-url-code">{intentUrl}</code>
          <button type="button" className="btn btn-sm" onClick={() => void handleCopyUrl()}>
            {copiedUrl ? <Check size={13} className="text-success" /> : <Copy size={13} />}
            {copiedUrl ? 'Đã sao chép URL' : 'Sao chép URL'}
          </button>
        </div>
      </details>
    </section>
  );
}
