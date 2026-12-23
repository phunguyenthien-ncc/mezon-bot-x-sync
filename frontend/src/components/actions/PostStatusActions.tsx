import { Ban, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import type { PostStatus } from '../../types/post';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface PostStatusActionsProps {
  status: PostStatus;
  hasActiveAlarm: boolean;
  postedAt: string | null;
  onUpdateStatus: (nextStatus: 'posted' | 'ignored') => Promise<void>;
}

export function PostStatusActions({
  status,
  hasActiveAlarm,
  postedAt,
  onUpdateStatus,
}: PostStatusActionsProps) {
  const [pendingAction, setPendingAction] = useState<'posted' | 'ignored' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    if (!pendingAction) return;
    try {
      setSubmitting(true);
      await onUpdateStatus(pendingAction);
      setPendingAction(null);
    } catch {
      // Error toast is already handled by parent onUpdateStatus
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card">
      <div className="section-header" style={{ marginBottom: 10 }}>
        <div>
          <h2 className="section-title">Cập nhật trạng thái</h2>
          <p className="section-subtitle">
            Sau khi bấm Post trên X, hãy đánh dấu đã đăng để tự động tắt báo thức nhắc lịch.
          </p>
        </div>
      </div>

      <div className="status-actions-row">
        <button
          type="button"
          className="btn btn-success"
          onClick={() => setPendingAction('posted')}
          disabled={status === 'posted' || submitting}
        >
          <CheckCircle2 size={15} />
          {status === 'posted' ? 'Đã đánh dấu đã đăng' : 'Đánh dấu đã đăng'}
        </button>

        <button
          type="button"
          className="btn btn-danger"
          onClick={() => setPendingAction('ignored')}
          disabled={status === 'ignored' || submitting}
        >
          <Ban size={15} />
          {status === 'ignored' ? 'Đã bỏ qua' : 'Bỏ qua'}
        </button>
      </div>

      {postedAt && (
        <p className="field-hint text-muted" style={{ marginTop: 10 }}>
          Đã đăng lúc:{' '}
          <strong>
            {new Intl.DateTimeFormat('vi-VN', {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(postedAt))}
          </strong>
        </p>
      )}

      <ConfirmDialog
        open={pendingAction === 'posted'}
        title="Xác nhận đánh dấu đã đăng?"
        description={
          hasActiveAlarm
            ? 'Bài viết sẽ chuyển sang trạng thái Đã đăng và báo thức đang bật của bài viết này sẽ tự động tắt.'
            : 'Bài viết sẽ chuyển sang trạng thái Đã đăng và lưu lại thời điểm hoàn tất.'
        }
        confirmLabel="Xác nhận đã đăng"
        confirmVariant="success"
        loading={submitting}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setPendingAction(null)}
      />

      <ConfirmDialog
        open={pendingAction === 'ignored'}
        title="Xác nhận bỏ qua bài viết?"
        description="Bài viết sẽ chuyển sang trạng thái Bỏ qua để ẩn khỏi danh sách chờ đăng."
        confirmLabel="Xác nhận bỏ qua"
        confirmVariant="danger"
        loading={submitting}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setPendingAction(null)}
      />
    </section>
  );
}
