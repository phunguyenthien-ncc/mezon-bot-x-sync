import { Ban, CheckCircle2, Sparkles } from 'lucide-react';
import type { PostStatus } from '../../types/post';
import { formatDateTime } from '../../utils/format';

interface PostStatusActionsProps {
  status: PostStatus;
  postedAt: string | null;
  highlighted?: boolean;
  submitting?: boolean;
  onRequestStatus: (nextStatus: 'posted' | 'ignored') => void;
}

export function PostStatusActions({
  status,
  postedAt,
  highlighted = false,
  submitting = false,
  onRequestStatus,
}: PostStatusActionsProps) {
  const isPosted = status === 'posted';
  const isIgnored = status === 'ignored';

  if (isPosted) {
    return (
      <section className="card status-action-card completed">
        <div className="status-completed-header">
          <span className="status-completed-icon" aria-hidden="true">
            <CheckCircle2 size={18} />
          </span>
          <div style={{ minWidth: 0 }}>
            <span className="step-kicker">Hoàn tất</span>
            <h2 className="section-title">Bài viết đã được đăng</h2>
          </div>
        </div>

        <p className="section-subtitle" style={{ marginTop: 8 }}>
          Trạng thái đã được cập nhật và báo thức nhắc lịch (nếu có) đã tự động tắt.
        </p>

        {postedAt && (
          <div className="status-completed-meta">
            <span>Đã đăng lúc</span>
            <strong>{formatDateTime(postedAt)}</strong>
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      className={`card status-action-card${highlighted ? ' highlighted' : ''}`}
    >
      <div className="section-header" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="step-kicker">Bước 2 · Sau khi bấm Post trên X</span>
          <h2 className="section-title">Xác nhận đã đăng lên X</h2>
          <p className="section-subtitle" style={{ marginTop: 0 }}>
            Nhấn nút bên dưới ngay sau khi đăng xong trên X để cập nhật danh sách và tắt báo thức.
          </p>
        </div>
      </div>

      {highlighted && (
        <div className="post-opened-hint">
          <Sparkles size={15} />
          <span>Bạn vừa mở trình soạn thảo X. Đã đăng bài xong chưa?</span>
        </div>
      )}

      <div className="status-actions-stack">
        <button
          type="button"
          className="btn btn-success btn-full btn-mark-posted"
          onClick={() => onRequestStatus('posted')}
          disabled={submitting}
        >
          <CheckCircle2 size={17} />
          {highlighted ? 'Đánh dấu đã đăng ngay' : 'Đánh dấu đã đăng'}
        </button>

        <button
          type="button"
          className="btn btn-danger btn-sm"
          style={{ width: '100%' }}
          onClick={() => onRequestStatus('ignored')}
          disabled={isIgnored || submitting}
        >
          <Ban size={14} />
          {isIgnored ? 'Đã bỏ qua bài viết này' : 'Bỏ qua bài viết này'}
        </button>
      </div>
    </section>
  );
}
