import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, Clock, Sparkles, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiClient } from '../api/client';
import { PostStatusActions } from '../components/actions/PostStatusActions';
import { XWebIntentCard } from '../components/actions/XWebIntentCard';
import { AlarmPanel } from '../components/alarm/AlarmPanel';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { Toast, type ToastMessage, type ToastVariant } from '../components/common/Toast';
import { AttachmentsGrid } from '../components/preview/AttachmentsGrid';
import { PreviewEditor } from '../components/preview/PreviewEditor';
import { UrlAttachmentBox } from '../components/preview/UrlAttachmentBox';
import type { Post, UpsertAlarmPayload } from '../types/post';
import { formatDateTime, STATUS_LABELS } from '../utils/format';

export function PostPreviewPage() {
  const { id } = useParams<{ id: string }>();
  return <PostPreviewContent key={id} id={id} />;
}

function PostPreviewContent({ id }: { id?: string }) {
  const [post, setPost] = useState<Post | null>(null);
  const [finalContent, setFinalContent] = useState('');
  const [includeUrl, setIncludeUrl] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [hasOpenedX, setHasOpenedX] = useState(false);
  const [pendingStatusAction, setPendingStatusAction] = useState<'posted' | 'ignored' | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const showToast = useCallback((text: string, variant: ToastVariant = 'info') => {
    setToast({ id: Date.now(), text, variant });
  }, []);

  const handleCloseToast = useCallback(() => {
    setToast(null);
  }, []);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiClient
      .getPost(id)
      .then((data) => {
        if (!cancelled) {
          setPost(data);
          setFinalContent(data.finalContent);
          setIncludeUrl(data.includeUrl);
          setCustomUrl(data.customUrl ?? '');
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Không tải được chi tiết bài viết');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="card" style={{ color: 'var(--text-muted)' }}>
        Đang tải chi tiết bài viết...
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="card">
        <p style={{ color: 'var(--danger)', marginTop: 0 }}>
          {error ?? 'Không tìm thấy bài viết.'}
        </p>
        <Link to="/" className="btn">
          <ArrowLeft size={16} /> Quay lại danh sách
        </Link>
      </div>
    );
  }

  const attachments = Array.isArray(post.attachments) ? post.attachments : [];
  const isPosted = post.status === 'posted';
  const isIgnored = post.status === 'ignored';
  const hasActiveAlarm = Boolean(post.alarm?.isEnabled);
  const showPostPublishCue = hasOpenedX && !isPosted;

  const saveContent = async (value: string) => {
    if (!id) return;
    const updated = await apiClient.updatePost(id, { final_content: value });
    setPost((current) => (current ? { ...current, finalContent: updated.finalContent } : current));
  };

  const saveUrl = async (payload: { include_url: boolean; custom_url: string | null }) => {
    if (!id) return;
    const updated = await apiClient.updatePost(id, payload);
    setPost((current) =>
      current
        ? { ...current, includeUrl: updated.includeUrl, customUrl: updated.customUrl }
        : current,
    );
  };

  const saveAlarm = async (payload: UpsertAlarmPayload) => {
    if (!id) return;
    const savedAlarm = await apiClient.upsertAlarm(id, payload);
    setPost((current) => {
      if (!current) return current;
      let nextStatus = current.status;
      if (savedAlarm.isEnabled && current.status === 'pending') {
        nextStatus = 'scheduled';
      } else if (!savedAlarm.isEnabled && current.status === 'scheduled') {
        nextStatus = 'pending';
      }
      return {
        ...current,
        status: nextStatus,
        alarm: savedAlarm,
      };
    });
    showToast(
      savedAlarm.isEnabled
        ? `Đã bật báo thức lúc ${savedAlarm.alarmTime}.`
        : 'Đã lưu và tắt báo thức.',
      'success',
    );
  };

  const handleConfirmStatusUpdate = async () => {
    if (!id || !pendingStatusAction) return;
    const nextStatus = pendingStatusAction;
    try {
      setUpdatingStatus(true);
      const updated = await apiClient.updatePost(id, { status: nextStatus });
      setPost(updated);
      setPendingStatusAction(null);
      if (nextStatus === 'posted') {
        setHasOpenedX(false);
        showToast('Đã đánh dấu bài viết là Đã đăng (tự động tắt báo thức).', 'success');
      } else {
        showToast('Đã chuyển bài viết sang trạng thái Bỏ qua.', 'info');
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Không thể cập nhật trạng thái bài viết.';
      showToast(message, 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header
        className={`card detail-sticky-bar${showPostPublishCue ? ' highlight-cue' : ''}${
          isPosted ? ' is-posted' : ''
        }`}
      >
        <div className="detail-sticky-info">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: 19 }}>Preview bài viết</h1>
            <span className={`badge badge-${post.status}`}>
              <span className={`status-dot status-dot-${post.status}`} />
              {STATUS_LABELS[post.status]}
            </span>
            {post.isDuplicate && (
              <span className="badge badge-duplicate">
                <AlertTriangle size={12} /> Nghi trùng lặp
              </span>
            )}
          </div>

          <div className="post-meta">
            <span className="meta-item">
              <User size={13} />
              Tác giả: <strong style={{ color: 'var(--text)' }}>{post.authorName}</strong>
            </span>
            <span className="meta-item">
              <Clock size={13} />
              Tạo lúc: {formatDateTime(post.createdAt)}
            </span>
            {post.postedAt && (
              <span className="meta-item" style={{ color: '#166534', fontWeight: 500 }}>
                <CheckCircle2 size={13} />
                Đã đăng: {formatDateTime(post.postedAt)}
              </span>
            )}
          </div>
        </div>

        <div className="detail-sticky-actions">
          {showPostPublishCue && (
            <span className="detail-cue-pill">
              <Sparkles size={13} /> Đã mở X — xác nhận sau khi đăng
            </span>
          )}

          {isPosted ? (
            <span className="posted-confirmed-pill">
              <CheckCircle2 size={16} />
              Đã đánh dấu đã đăng
            </span>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-success btn-mark-posted"
                onClick={() => setPendingStatusAction('posted')}
                disabled={updatingStatus}
              >
                <CheckCircle2 size={17} />
                {showPostPublishCue ? 'Đánh dấu đã đăng ngay' : 'Đánh dấu đã đăng'}
              </button>

              {!isIgnored && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setPendingStatusAction('ignored')}
                  disabled={updatingStatus}
                  title="Chuyển bài viết sang trạng thái Bỏ qua"
                >
                  <Ban size={14} />
                  Bỏ qua
                </button>
              )}
            </>
          )}
        </div>
      </header>

      <div className="grid-two">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <PreviewEditor
            value={finalContent}
            rawContent={post.rawContent}
            onChange={setFinalContent}
            onSave={saveContent}
          />
          <UrlAttachmentBox
            includeUrl={includeUrl}
            customUrl={customUrl}
            onChange={({ includeUrl: nextInclude, customUrl: nextUrl }) => {
              setIncludeUrl(nextInclude);
              setCustomUrl(nextUrl);
            }}
            onSave={saveUrl}
          />
          <AttachmentsGrid
            attachments={attachments}
            onNotify={(message, variant) => showToast(message, variant ?? 'info')}
          />
        </div>

        <div className="stack">
          <XWebIntentCard
            text={finalContent}
            includeUrl={includeUrl}
            customUrl={customUrl}
            attachmentCount={attachments.length}
            onOpened={() => {
              setHasOpenedX(true);
              showToast(
                'Đã mở khung soạn thảo X. Sau khi bấm Post trên X, hãy nhấn "Đánh dấu đã đăng".',
                'info',
              );
            }}
          />

          <PostStatusActions
            status={post.status}
            postedAt={post.postedAt}
            highlighted={showPostPublishCue}
            submitting={updatingStatus}
            onRequestStatus={setPendingStatusAction}
          />

          <AlarmPanel
            alarm={post.alarm ?? null}
            authorMezonId={post.authorMezonId}
            authorName={post.authorName}
            onSave={saveAlarm}
            disabled={isPosted || isIgnored}
          />
        </div>
      </div>

      <ConfirmDialog
        open={pendingStatusAction === 'posted'}
        title="Xác nhận đánh dấu đã đăng?"
        description={
          hasActiveAlarm
            ? 'Bài viết sẽ chuyển sang trạng thái Đã đăng và báo thức đang bật của bài viết này sẽ tự động tắt.'
            : 'Bài viết sẽ chuyển sang trạng thái Đã đăng và lưu lại thời điểm hoàn tất.'
        }
        confirmLabel="Xác nhận đã đăng"
        confirmVariant="success"
        loading={updatingStatus}
        onConfirm={() => void handleConfirmStatusUpdate()}
        onCancel={() => setPendingStatusAction(null)}
      />

      <ConfirmDialog
        open={pendingStatusAction === 'ignored'}
        title="Xác nhận bỏ qua bài viết?"
        description="Bài viết sẽ chuyển sang trạng thái Bỏ qua để ẩn khỏi danh sách chờ đăng."
        confirmLabel="Xác nhận bỏ qua"
        confirmVariant="danger"
        loading={updatingStatus}
        onConfirm={() => void handleConfirmStatusUpdate()}
        onCancel={() => setPendingStatusAction(null)}
      />

      <Toast toast={toast} onClose={handleCloseToast} />
    </div>
  );
}
