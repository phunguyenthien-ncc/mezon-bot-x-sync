import { AlertTriangle, ExternalLink, Send } from 'lucide-react';
import {
  buildXWebIntentUrl,
  countTotalXCharacters,
  openXWebIntent,
  X_MAX_CHAR_COUNT,
} from '../../utils/xWebIntent';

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

  const totalChars = countTotalXCharacters({ text, includeUrl, customUrl });
  const isOverLimit = totalChars > X_MAX_CHAR_COUNT;
  const hasContent = text.trim().length > 0 || (includeUrl && customUrl.trim().length > 0);
  const canPublish = hasContent && !isOverLimit;

  const handlePublish = () => {
    if (!canPublish) return;
    const openedUrl = openXWebIntent({
      text,
      includeUrl,
      customUrl,
    });
    onOpened?.(openedUrl);
  };

  return (
    <section className="card">
      <div className="section-header">
        <div>
          <span className="step-kicker">Bước 1 · Soạn thảo & Đăng</span>
          <h2 className="section-title" style={{ marginTop: 2 }}>
            Đăng lên X (Web Intent)
          </h2>
          <p className="section-subtitle">
            Mở trình soạn thảo chính thức của X trong tab mới với nội dung đã chuẩn bị sẵn.
          </p>
        </div>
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

      {isOverLimit && (
        <div className="alert alert-warning" role="alert" style={{ marginTop: 10 }}>
          <AlertTriangle size={16} />
          <span>
            Nội dung + link đang vượt quá giới hạn {X_MAX_CHAR_COUNT} ký tự ({totalChars}/
            {X_MAX_CHAR_COUNT}). Hãy rút gọn trước khi đăng lên X.
          </span>
        </div>
      )}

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
