import { Check, Copy, Download, FileText, Image as ImageIcon, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { buildMediaProxyUrl } from '../../api/posts';
import type { PostAttachment } from '../../types/post';
import {
  copyImageToClipboard,
  downloadAttachment,
  isImageAttachment,
} from '../../utils/imageClipboard';

interface AttachmentsGridProps {
  attachments: PostAttachment[];
  onNotify?: (message: string) => void;
}

export function AttachmentsGrid({ attachments, onNotify }: AttachmentsGridProps) {
  const [copyingIdx, setCopyingIdx] = useState<number | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [downloadingIdx, setDownloadingIdx] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!attachments || attachments.length === 0) {
    return (
      <section className="card">
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title">Tệp đính kèm (0)</h2>
            <p className="section-subtitle">Bài viết này không có ảnh hoặc tệp đính kèm từ Mezon.</p>
          </div>
        </div>
      </section>
    );
  }

  const handleCopy = async (attachment: PostAttachment, idx: number) => {
    setErrorMsg(null);
    setCopyingIdx(idx);
    try {
      await copyImageToClipboard(attachment.url);
      setCopiedIdx(idx);
      onNotify?.(`Đã copy ảnh "${attachment.filename}" vào Clipboard! Bạn có thể Ctrl+V vào X.`);
      window.setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 2200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể copy ảnh vào Clipboard.';
      setErrorMsg(msg);
      onNotify?.(msg);
    } finally {
      setCopyingIdx(null);
    }
  };

  const handleDownload = async (attachment: PostAttachment, idx: number) => {
    setErrorMsg(null);
    setDownloadingIdx(idx);
    try {
      await downloadAttachment(attachment);
      onNotify?.(`Đang tải xuống "${attachment.filename}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tải tệp xuống.';
      setErrorMsg(msg);
      onNotify?.(msg);
    } finally {
      setDownloadingIdx(null);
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
          const isCopying = copyingIdx === idx;
          const isCopied = copiedIdx === idx;
          const isDownloading = downloadingIdx === idx;

          return (
            <div key={`${att.url}-${idx}`} className="attachment-card">
              <div className="attachment-thumb">
                {isImg ? (
                  <img src={proxySrc} alt={att.filename} loading="lazy" />
                ) : (
                  <div className="attachment-file-placeholder">
                    <FileText size={28} />
                    <span>{att.mime_type || 'file'}</span>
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
    </section>
  );
}
