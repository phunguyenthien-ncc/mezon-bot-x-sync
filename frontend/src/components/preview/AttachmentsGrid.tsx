import {
  ChevronLeft,
  ChevronRight,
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
import {
  downloadAttachment,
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
  const [downloadingSet, setDownloadingSet] = useState<Set<number>>(() => new Set());
  const [brokenImages, setBrokenImages] = useState<Set<number>>(() => new Set());
  const [resolvedUrls, setResolvedUrls] = useState<Record<number, string>>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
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

  const handleDownload = async (attachment: PostAttachment, idx: number) => {
    setErrorMsg(null);
    setDownloadingSet((prev) => new Set(prev).add(idx));
    try {
      await downloadAttachment(attachment, {
        refreshUrl: () => refreshSignedUrl(attachment.url, idx),
      });
      onNotify?.(`Đang mở tải xuống "${attachment.filename}".`, 'info');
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
            Chuột phải vào ảnh → chọn <strong>Copy image</strong> để dán (Ctrl+V) trực tiếp vào khung soạn X; bấm ảnh để phóng to.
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
                  {isImg && (
                    <span
                      className="media-copy-hint"
                      title="Nhấn chuột phải vào ảnh phía trên rồi chọn Copy image (Sao chép hình ảnh)"
                    >
                      <MousePointerClick size={12} />
                      Chuột phải → Copy image
                    </span>
                  )}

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
              <span className="lightbox-copy-hint">
                <MousePointerClick size={13} /> Chuột phải vào ảnh → Copy image
              </span>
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
