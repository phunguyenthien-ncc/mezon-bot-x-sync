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
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildMediaProxyUrl } from '../../api/client';
import type { PostAttachment } from '../../types/post';
import {
  copyImageToClipboard,
  downloadAttachment,
  isImageAttachment,
} from '../../utils/imageClipboard';
import { DownloadAllButton } from '../DownloadAllButton';

interface AttachmentsGridProps {
  attachments: PostAttachment[];
  onNotify?: (message: string, variant?: 'info' | 'success' | 'error') => void;
}

export function AttachmentsGrid({ attachments, onNotify }: AttachmentsGridProps) {
  const [copyingSet, setCopyingSet] = useState<Set<number>>(() => new Set());
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [downloadingSet, setDownloadingSet] = useState<Set<number>>(() => new Set());
  const [brokenImages, setBrokenImages] = useState<Set<number>>(() => new Set());
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const imageIndices = useMemo(
    () =>
      attachments
        .map((att, idx) => ({ att, idx }))
        .filter(({ att, idx }) => isImageAttachment(att) && !brokenImages.has(idx)),
    [attachments, brokenImages],
  );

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

  const handleCopy = async (attachment: PostAttachment, idx: number) => {
    setErrorMsg(null);
    setCopyingSet((prev) => new Set(prev).add(idx));
    try {
      await copyImageToClipboard(attachment.url);
      setCopiedIdx(idx);
      onNotify?.(
        `Đã sao chép ảnh "${attachment.filename}" dạng PNG. Bạn có thể dán (Ctrl+V) vào X.`,
        'success',
      );
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 2200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể sao chép ảnh vào Clipboard.';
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
      await downloadAttachment(attachment);
      onNotify?.(`Đang tải xuống "${attachment.filename}".`, 'info');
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
            Bấm ảnh để phóng to; dùng <strong>Copy PNG</strong> để dán trực tiếp vào khung soạn X.
          </p>
        </div>

        <DownloadAllButton
          attachments={attachments}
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
        {attachments.map((att, idx) => {
          const isImg = isImageAttachment(att);
          const proxySrc = buildMediaProxyUrl(att.url);
          const isCopying = copyingSet.has(idx);
          const isCopied = copiedIdx === idx;
          const isDownloading = downloadingSet.has(idx);
          const isBroken = brokenImages.has(idx);
          const imgListPos = imageIndices.findIndex((entry) => entry.idx === idx);

          return (
            <div key={`${att.url}-${idx}`} className="media-card">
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
                      src={proxySrc}
                      alt={att.filename}
                      loading="lazy"
                      onError={() => setBrokenImages((prev) => new Set(prev).add(idx))}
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
                      <button
                        type="button"
                        className="media-overlay-btn"
                        title="Copy ảnh dạng PNG"
                        aria-label={`Copy ${att.filename}`}
                        onClick={() => void handleCopy(att, idx)}
                        disabled={isCopying}
                      >
                        {isCopied ? <Check size={13} /> : <Copy size={13} />}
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
                      {isCopied ? 'Đã copy' : 'Copy PNG'}
                    </button>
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
              src={buildMediaProxyUrl(activeLightbox.att.url)}
              alt={activeLightbox.att.filename}
              className="lightbox-img"
            />
            <div className="lightbox-bar">
              <span>
                {activeLightbox.att.filename} ({(lightboxIndex ?? 0) + 1}/{imageIndices.length})
              </span>
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => void handleCopy(activeLightbox.att, activeLightbox.idx)}
              >
                <Copy size={13} /> Copy PNG
              </button>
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
