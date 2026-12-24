import {
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
  const [lightbox, setLightbox] = useState<{ src: string; filename: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  if (!attachments || attachments.length === 0) {
    return (
      <section className="card">
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title">Tệp đính kèm (0)</h2>
            <p className="section-subtitle">
              Bài viết này không có ảnh hoặc tệp đính kèm từ Mezon.
            </p>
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
        `Đã copy ảnh "${attachment.filename}" vào Clipboard! Bạn có thể Ctrl+V vào X.`,
        'success',
      );
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 2200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể copy ảnh vào Clipboard.';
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

  return (
    <section className="card">
      <div className="section-header">
        <div>
          <h2 className="section-title">
            <ImageIcon size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Tệp đính kèm ({attachments.length})
          </h2>
          <p className="section-subtitle">
            Bấm <strong>Copy Image</strong> để sao chép ảnh dạng PNG (qua proxy) rồi dán trực tiếp
            vào khung soạn thảo X.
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
        <div className="alert alert-danger" style={{ marginBottom: 12 }} role="alert">
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="attachments-grid">
        {attachments.map((att, idx) => {
          const isImg = isImageAttachment(att);
          const proxySrc = buildMediaProxyUrl(att.url);
          const isCopying = copyingSet.has(idx);
          const isCopied = copiedIdx === idx;
          const isDownloading = downloadingSet.has(idx);
          const isBroken = brokenImages.has(idx);

          return (
            <div key={`${att.url}-${idx}`} className="attachment-card">
              <div
                className={`attachment-thumb${isImg && !isBroken ? ' clickable' : ''}`}
                onClick={() => {
                  if (isImg && !isBroken) {
                    setLightbox({ src: proxySrc, filename: att.filename || `attachment-${idx + 1}` });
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
                    <span className="attachment-zoom-hint" aria-hidden="true">
                      <Maximize2 size={14} />
                    </span>
                  </>
                ) : (
                  <div className="attachment-file-placeholder">
                    <FileText size={28} />
                    <span>{isBroken ? 'Không tải được ảnh' : att.mime_type || 'file'}</span>
                  </div>
                )}
              </div>

              <div className="attachment-body">
                <div className="attachment-name" title={att.filename}>
                  {att.filename || `attachment-${idx + 1}`}
                </div>

                <div className="attachment-actions">
                  {isImg && (
                    <button
                      type="button"
                      className={`btn btn-sm ${isCopied ? 'btn-success' : 'btn-accent'}`}
                      onClick={() => void handleCopy(att, idx)}
                      disabled={isCopying}
                    >
                      {isCopying ? (
                        <Loader2 size={14} className="spin" />
                      ) : isCopied ? (
                        <Check size={14} />
                      ) : (
                        <Copy size={14} />
                      )}
                      {isCopied ? 'Đã copy' : 'Copy Image'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleDownload(att, idx)}
                    disabled={isDownloading}
                    title="Tải xuống tệp này"
                  >
                    {isDownloading ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    Download
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {lightbox && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Xem ảnh ${lightbox.filename}`}
          onClick={() => setLightbox(null)}
        >
          <div className="lightbox-wrap" onClick={(e) => e.stopPropagation()}>
            <img src={lightbox.src} alt={lightbox.filename} className="lightbox-img" />
            <div className="lightbox-caption">{lightbox.filename} · Nhấn Esc để đóng</div>
          </div>
        </div>
      )}
    </section>
  );
}
