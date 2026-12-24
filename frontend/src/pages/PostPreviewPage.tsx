import { AlertTriangle, ArrowLeft, Calendar, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiClient } from '../api/client';
import { PostStatusActions } from '../components/actions/PostStatusActions';
import { XWebIntentCard } from '../components/actions/XWebIntentCard';
import { AlarmPanel } from '../components/alarm/AlarmPanel';
import { Toast, type ToastMessage, type ToastVariant } from '../components/common/Toast';
import { AttachmentsGrid } from '../components/preview/AttachmentsGrid';
import { LiveXPreview } from '../components/preview/LiveXPreview';
import { PreviewEditor } from '../components/preview/PreviewEditor';
import { UrlAttachmentBox } from '../components/preview/UrlAttachmentBox';
import type { Post, PostStatus, UpsertAlarmPayload } from '../types/post';
import { formatDateTime } from '../utils/format';

const STATUS_LABELS: Record<PostStatus, string> = {
  pending: 'Chờ đăng',
  scheduled: 'Đã hẹn giờ',
  posted: 'Đã đăng',
  ignored: 'Bỏ qua',
};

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
      <div className="stack" aria-busy="true">
        <div className="preview-hero">
          <div className="skeleton" style={{ width: 220, height: 24 }} />
          <div className="skeleton" style={{ width: 160, height: 18 }} />
        </div>
        <div className="grid-two">
          <div className="card stack">
            <div className="skeleton" style={{ width: 180, height: 20 }} />
            <div className="skeleton" style={{ width: '100%', height: 180 }} />
          </div>
          <div className="card stack">
            <div className="skeleton" style={{ width: 160, height: 20 }} />
            <div className="skeleton" style={{ width: '100%', height: 46 }} />
          </div>
        </div>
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
          <ArrowLeft size={16} /> Quay lại Dashboard
        </Link>
      </div>
    );
  }

  const attachments = Array.isArray(post.attachments) ? post.attachments : [];

  const saveContent = async (value: string) => {
    if (!id) return;
    const updated = await apiClient.updatePost(id, { final_content: value });
    setPost((current) => current ? { ...current, finalContent: updated.finalContent } : current);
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

  const updateStatus = async (nextStatus: 'posted' | 'ignored') => {
    if (!id) return;
    try {
      const updated = await apiClient.updatePost(id, { status: nextStatus });
      setPost(updated);
      if (nextStatus === 'posted') {
        showToast('Đã đánh dấu bài viết là Đã đăng (tự động tắt báo thức).', 'success');
      } else {
        showToast('Đã chuyển bài viết sang trạng thái Bỏ qua.', 'info');
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Không thể cập nhật trạng thái bài viết.';
      showToast(message, 'error');
      throw err;
    }
  };

  return (
    <div className="stack">
      <div className="preview-hero">
        <div className="preview-hero-left">
          <h1 className="page-title" style={{ fontSize: 20 }}>
            Preview bài viết
          </h1>
          <span className={`badge badge-${post.status}`}>{STATUS_LABELS[post.status]}</span>
          {post.isDuplicate && (
            <span className="badge badge-duplicate">
              <AlertTriangle size={12} /> Nghi trùng lặp
            </span>
          )}
        </div>

        <div className="preview-hero-meta">
          <span className="meta-chip">
            <User size={14} />
            <strong>{post.authorName}</strong>
          </span>
          <span className="meta-chip">
            <Calendar size={14} />
            {formatDateTime(post.createdAt)}
          </span>
        </div>
      </div>

      {post.isDuplicate && (
        <div className="alert alert-danger" style={{ marginTop: 0 }} role="alert">
          <AlertTriangle size={16} />
          <span>
            Bài viết này có nội dung trùng khớp với một bài viết trước đó
            {post.duplicateOf ? (
              <>
                {' '}
                của <strong>{post.duplicateOf.authorName}</strong> (
                <Link to={`/posts/${post.duplicateOf.id}`} className="inline-link">
                  xem bài gốc
                </Link>
                )
              </>
            ) : null}
            . Hãy kiểm tra kỹ trước khi đăng lên X.
          </span>
        </div>
      )}

      <div className="grid-two">
        <div className="stack">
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
          <LiveXPreview
            authorName={post.authorName}
            text={finalContent}
            includeUrl={includeUrl}
            customUrl={customUrl}
            attachments={attachments}
          />
        </div>

        <div className="stack sticky-sidebar">
          <XWebIntentCard
            text={finalContent}
            includeUrl={includeUrl}
            customUrl={customUrl}
            attachmentCount={attachments.length}
            onOpened={() => showToast('Đã mở khung soạn thảo X trong tab mới.', 'info')}
          />

          <AlarmPanel
            alarm={post.alarm ?? null}
            authorMezonId={post.authorMezonId}
            authorName={post.authorName}
            onSave={saveAlarm}
            disabled={post.status === 'posted' || post.status === 'ignored'}
          />

          <PostStatusActions
            status={post.status}
            hasActiveAlarm={Boolean(post.alarm?.isEnabled)}
            postedAt={post.postedAt}
            onUpdateStatus={updateStatus}
          />
        </div>
      </div>
      <Toast toast={toast} onClose={handleCloseToast} />
    </div>
  );
}
