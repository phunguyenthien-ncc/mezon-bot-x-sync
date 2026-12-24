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

  return (
    <section
      className={`card status-action-card${highlighted && !isPosted ? ' highlighted' : ''}${
        isPosted ? ' completed' : ''
      }`}
    >
      <div className="section-header" style={{ marginBottom: 12 }}>
        <div>
          <span className="step-kicker">
            {isPosted ? 'Hoàn tất' : 'Bước 2 · Sau khi bấm Post trên X'}
          </span>
          <h2 className="section-title" style={{ marginTop: 2 }}>
            {isPosted ? 'Bài viết đã được đăng' : 'Xác nhận đã đăng lên X'}
          </h2>
          <p className="section-subtitle">
            {isPosted
              ? 'Trạng thái đã được cập nhật và báo thức nhắc lịch (nếu có) đã tự động tắt.'
              : 'Nhấn nút bên dưới ngay sau khi đăng xong trên X để cập nhật danh sách và tắt báo thức.'}
          </p>
        </div>
      </div>

      {highlighted && !isPosted && (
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
          disabled={isPosted || submitting}
        >
          <CheckCircle2 size={18} />
          {isPosted
            ? 'Đã đánh dấu đã đăng'
            : highlighted
              ? 'Đánh dấu đã đăng ngay'
              : 'Đánh dấu đã đăng'}
        </button>

        {!isPosted && (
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
        )}
      </div>

      {postedAt && (
        <p className="field-hint text-muted" style={{ marginTop: 10 }}>
          Đã đăng lúc: <strong>{formatDateTime(postedAt)}</strong>
        </p>
      )}
    </section>
  );
}
