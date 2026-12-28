import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  MousePointerClick,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '../../api/client';
import type { PostAttachment } from '../../types/post';
import { useMezonExtension } from '../../utils/extensionBridge';
import {
  copyImageToClipboard,
  downloadAttachment,
  isClipboardImageSupported,
  isImageAttachment,
  isMezonCdnUrl,
} from '../../utils/imageClipboard';
import { DownloadAllButton } from '../DownloadAllButton';

interface AttachmentsGridProps {
  attachments: PostAttachment[];
  mezonChannelId?: string;
  onNotify?: (message: string, variant?: 'info' | 'success' | 'error') => void;
}

export function AttachmentsGrid({
  attachments,
  mezonChannelId,
  onNotify,
}: AttachmentsGridProps) {
  const hasExtension = useMezonExtension();
  const canOneClickCopy = hasExtension && isClipboardImageSupported();
  const [copyingSet, setCopyingSet] = useState<Set<number>>(() => new Set());
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [downloadingSet, setDownloadingSet] = useState<Set<number>>(() => new Set());
  const [brokenImages, setBrokenImages] = useState<Set<number>>(() => new Set());
  const [resolvedUrls, setResolvedUrls] = useState<Record<number, string>>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const retriedSignRef = useRef<Set<number>>(new Set());

  const effectiveAttachments = useMemo(
    () =>
      attachments.map((att, idx) =>
        resolvedUrls[idx] ? { ...att, url: resolvedUrls[idx] } : att,
      ),
    [attachments, resolvedUrls],
  );

  const imageIndices = useMemo(
    () =>
      effectiveAttachments
        .map((att, idx) => ({ att, idx }))
        .filter(({ att, idx }) => isImageAttachment(att) && !brokenImages.has(idx)),
    [effectiveAttachments, brokenImages],
  );

  useEffect(() => {
    setResolvedUrls({});
    setBrokenImages(new Set());
    retriedSignRef.current.clear();
  }, [attachments]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLightboxIndex(null);
      } else if (event.key === 'ArrowRight' && imageIndices.length > 1) {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % imageIndices.length));
      } else if (event.key === 'ArrowLeft' && imageIndices.length > 1) {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev - 1 + imageIndices.length) % imageIndices.length,
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, imageIndices.length]);

  if (!attachments || attachments.length === 0) {
    return (
      <section className="card">
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title">
              <ImageIcon size={15} /> Thư viện media (0)
            </h2>
            <p className="section-subtitle">Bài viết này không có ảnh hoặc tệp đính kèm từ Mezon.</p>
          </div>
        </div>
      </section>
    );
  }

  const refreshSignedUrl = async (rawUrl: string, idx: number): Promise<string | null> => {
    if (!isMezonCdnUrl(rawUrl)) return null;
    try {
      const res = await apiClient.signMediaUrl(rawUrl, {
        channelId: mezonChannelId,
        refresh: true,
      });
      if (res.signed && res.url && res.url !== rawUrl) {
        setResolvedUrls((prev) => ({ ...prev, [idx]: res.url }));
        return res.url;
      }
    } catch {
      // Ignore refresh failure
    }
    return null;
  };

  const handleImageError = (att: PostAttachment, idx: number) => {
    if (isMezonCdnUrl(att.url) && !retriedSignRef.current.has(idx)) {
      retriedSignRef.current.add(idx);
      void refreshSignedUrl(att.url, idx).then((nextUrl) => {
        if (!nextUrl) {
          setBrokenImages((prev) => new Set(prev).add(idx));
        }
      });
      return;
    }
    setBrokenImages((prev) => new Set(prev).add(idx));
  };

  const handleCopy = async (attachment: PostAttachment, idx: number) => {
    setErrorMsg(null);
    setCopyingSet((prev) => new Set(prev).add(idx));
    try {
      await copyImageToClipboard(attachment.url, {
        useExtension: hasExtension,
        filename: attachment.filename,
        mimeType: attachment.mime_type,
        refreshUrl: () => refreshSignedUrl(attachment.url, idx),
      });
      setCopiedIdx(idx);
      onNotify?.(
        `Đã sao chép ảnh "${attachment.filename}". Bạn có thể dán (Ctrl+V) vào X.`,
        'success',
      );
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 2200);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể sao chép ảnh vào Clipboard. Hãy chuột phải vào ảnh → Copy image.';
      setErrorMsg(msg);
      onNotify?.(msg, 'error');
    } finally {
      setCopyingSet((prev) => {
        const next = new Set(prev);
        next.delete(idx);
        return next;
      });
    }
  };

  const handleDownload = async (attachment: PostAttachment, idx: number) => {
    setErrorMsg(null);
    setDownloadingSet((prev) => new Set(prev).add(idx));
    try {
      await downloadAttachment(attachment, {
        useExtension: hasExtension,
        refreshUrl: () => refreshSignedUrl(attachment.url, idx),
      });
      onNotify?.(
        hasExtension
          ? `Đang tải xuống "${attachment.filename}".`
          : `Đang mở tải xuống "${attachment.filename}".`,
        'info',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tải tệp xuống.';
      setErrorMsg(msg);
      onNotify?.(msg, 'error');
    } finally {
      setDownloadingSet((prev) => {
        const next = new Set(prev);
        next.delete(idx);
        return next;
      });
    }
  };

  const activeLightbox =
    lightboxIndex !== null && imageIndices[lightboxIndex] ? imageIndices[lightboxIndex] : null;

  return (
    <section className="card">
      <div className="section-header">
        <div>
          <h2 className="section-title">
            <ImageIcon size={15} />
            Thư viện media ({attachments.length})
          </h2>
          <p className="section-subtitle">
            {canOneClickCopy ? (
              <>
                Extension đã kết nối — dùng <strong>Copy ảnh</strong> 1-click (hoặc nút <strong>Mở X & tự gắn ảnh</strong> bên phải); vẫn có thể chuột phải → Copy image.
              </>
            ) : (
              <>
                Chuột phải vào ảnh → chọn <strong>Copy image</strong> để dán (Ctrl+V) trực tiếp vào khung soạn X; bấm ảnh để phóng to.
              </>
            )}
          </p>
        </div>

        <DownloadAllButton
          attachments={effectiveAttachments}
          onComplete={({ succeeded, failed }) => {
            onNotify?.(
              failed > 0
                ? `Đã tải ${succeeded}/${attachments.length} tệp (${failed} lỗi)`
                : `Đã tải xong ${succeeded} tệp đính kèm`,
              failed > 0 ? 'error' : 'success',
            );
          }}
        />
      </div>

      {errorMsg && (
        <div className="alert alert-danger" style={{ marginBottom: 12, marginTop: 0 }} role="alert">
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="media-grid">
        {effectiveAttachments.map((att, idx) => {
          const isImg = isImageAttachment(att);
          const isCopying = copyingSet.has(idx);
          const isCopied = copiedIdx === idx;
          const isDownloading = downloadingSet.has(idx);
          const isBroken = brokenImages.has(idx);
          const imgListPos = imageIndices.findIndex((entry) => entry.idx === idx);

          return (
            <div key={`${attachments[idx]?.url ?? att.url}-${idx}`} className="media-card">
              <div
                className={`media-thumb${isImg && !isBroken ? ' clickable' : ''}`}
                onClick={() => {
                  if (isImg && !isBroken && imgListPos >= 0) {
                    setLightboxIndex(imgListPos);
                  }
                }}
              >
                {isImg && !isBroken ? (
                  <>
                    <img
                      src={att.url}
                      alt={att.filename}
                      title="Chuột phải → Copy image để sao chép; bấm để phóng to"
                      loading="lazy"
                      onError={() => handleImageError(att, idx)}
                    />
                    <div className="media-hover-bar" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="media-overlay-btn"
                        title="Phóng to ảnh"
                        aria-label={`Phóng to ${att.filename}`}
                        onClick={() => imgListPos >= 0 && setLightboxIndex(imgListPos)}
                      >
                        <Maximize2 size={13} />
                      </button>
                      {canOneClickCopy && (
                        <button
                          type="button"
                          className="media-overlay-btn"
                          title="Copy ảnh qua Extension"
                          aria-label={`Copy ${att.filename}`}
                          onClick={() => void handleCopy(att, idx)}
                          disabled={isCopying}
                        >
                          {isCopied ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }} className="text-muted">
                    <FileText size={24} />
                    <span style={{ fontSize: 11.5 }}>{isBroken ? 'Lỗi tải ảnh' : att.mime_type || 'file'}</span>
                  </div>
                )}
              </div>

              <div className="media-body">
                <div className="media-name" title={att.filename}>
                  {att.filename || `attachment-${idx + 1}`}
                </div>
                <div className="media-actions">
                  {isImg &&
                    (canOneClickCopy ? (
                      <button
                        type="button"
                        className={`btn btn-sm ${isCopied ? 'btn-success' : 'btn-accent'}`}
                        style={{ flex: 1 }}
                        onClick={() => void handleCopy(att, idx)}
                        disabled={isCopying}
                      >
                        {isCopying ? (
                          <Loader2 size={13} className="spin" />
                        ) : isCopied ? (
                          <Check size={13} />
                        ) : (
                          <Copy size={13} />
                        )}
                        {isCopied ? 'Đã copy' : 'Copy ảnh'}
                      </button>
                    ) : (
                      <span
                        className="media-copy-hint"
                        title="Nhấn chuột phải vào ảnh phía trên rồi chọn Copy image (Sao chép hình ảnh)"
                      >
                        <MousePointerClick size={12} />
                        Chuột phải → Copy image
                      </span>
                    ))}

                  <button
                    type="button"
                    className="btn btn-sm btn-icon"
                    onClick={() => void handleDownload(att, idx)}
                    disabled={isDownloading}
                    title="Tải xuống tệp này"
                    aria-label={`Tải xuống ${att.filename}`}
                  >
                    {isDownloading ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {activeLightbox && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Xem ảnh ${activeLightbox.att.filename}`}
          onClick={() => setLightboxIndex(null)}
        >
          {imageIndices.length > 1 && (
            <button
              type="button"
              className="lightbox-nav prev"
              aria-label="Ảnh trước"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((prev) =>
                  prev === null ? null : (prev - 1 + imageIndices.length) % imageIndices.length,
                );
              }}
            >
              <ChevronLeft size={20} />
            </button>
          )}

          <div className="lightbox-stage" onClick={(e) => e.stopPropagation()}>
            <img
              src={activeLightbox.att.url}
              alt={activeLightbox.att.filename}
              title="Chuột phải → Copy image để sao chép ảnh"
              className="lightbox-img"
            />
            <div className="lightbox-bar">
              <span>
                {activeLightbox.att.filename} ({(lightboxIndex ?? 0) + 1}/{imageIndices.length})
              </span>
              {canOneClickCopy ? (
                <button
                  type="button"
                  className="btn btn-sm btn-accent"
                  onClick={() => void handleCopy(activeLightbox.att, activeLightbox.idx)}
                  disabled={copyingSet.has(activeLightbox.idx)}
                >
                  {copyingSet.has(activeLightbox.idx) ? (
                    <Loader2 size={13} className="spin" />
                  ) : copiedIdx === activeLightbox.idx ? (
                    <Check size={13} />
                  ) : (
                    <Copy size={13} />
                  )}
                  {copiedIdx === activeLightbox.idx ? 'Đã copy' : 'Copy ảnh'}
                </button>
              ) : (
                <span className="lightbox-copy-hint">
                  <MousePointerClick size={13} /> Chuột phải vào ảnh → Copy image
                </span>
              )}
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-icon"
                style={{ color: '#ffffff' }}
                onClick={() => setLightboxIndex(null)}
                aria-label="Đóng xem ảnh"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {imageIndices.length > 1 && (
            <button
              type="button"
              className="lightbox-nav next"
              aria-label="Ảnh tiếp theo"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((prev) =>
                  prev === null ? null : (prev + 1) % imageIndices.length,
                );
              }}
            >
              <ChevronRight size={20} />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
