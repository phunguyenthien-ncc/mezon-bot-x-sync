import { CheckCircle2, ExternalLink, Image as ImageIcon, Link2, Send } from 'lucide-react';
import { buildXWebIntentUrl, openXWebIntent } from '../../utils/xWebIntent';

interface XWebIntentCardProps {
  text: string;
  includeUrl: boolean;
  customUrl: string;
  attachmentCount: number;
  onOpened?: (url: string) => void;
}

export function XWebIntentCard({
  text,
  includeUrl,
  customUrl,
  attachmentCount,
  onOpened,
}: XWebIntentCardProps) {
  const intentUrl = buildXWebIntentUrl({
    text,
    includeUrl,
    customUrl,
  });

  const canPublish = text.trim().length > 0 || (includeUrl && customUrl.trim().length > 0);

  const handlePublish = () => {
    const openedUrl = openXWebIntent({
      text,
      includeUrl,
      customUrl,
    });
    onOpened?.(openedUrl);
  };

  return (
    <section className="card intent-card">
      <div className="section-header">
        <div>
          <h2 className="section-title">Đăng lên X (Web Intent)</h2>
          <p className="section-subtitle">
            Mở trình soạn thảo chính thức của X trong tab mới với nội dung đã chuẩn bị sẵn.
          </p>
        </div>
      </div>

      <div className="readiness-pills">
        <span className={`readiness-pill${text.trim() ? ' ready' : ''}`}>
          <CheckCircle2 size={12} />
          {text.trim() ? 'Nội dung sẵn sàng' : 'Chưa có text'}
        </span>
        {includeUrl && customUrl.trim() && (
          <span className="readiness-pill ready">
            <Link2 size={12} /> Kèm URL
          </span>
        )}
        {attachmentCount > 0 && (
          <span className="readiness-pill">
            <ImageIcon size={12} /> {attachmentCount} tệp đính kèm
          </span>
        )}
      </div>

      <button
        type="button"
        className="btn btn-primary btn-full"
        onClick={handlePublish}
        disabled={!canPublish}
      >
        <Send size={15} />
        Đăng lên X
        <ExternalLink size={14} />
      </button>

      {attachmentCount > 0 && (
        <p className="field-hint text-muted" style={{ marginTop: 10 }}>
          Bài viết có <strong>{attachmentCount}</strong> tệp đính kèm. Hãy bấm{' '}
          <strong>Copy Image</strong> ở cột trái rồi dán (<code>Ctrl+V</code>) vào khung soạn thảo
          X sau khi mở tab.
        </p>
      )}

      <details className="intent-preview-details">
        <summary>Xem URL X Web Intent (realtime)</summary>
        <code className="intent-url-preview">{intentUrl}</code>
      </details>
    </section>
  );
}
