import { AlertTriangle, ArrowLeft, Calendar, Loader2, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getPostById, updatePost, upsertPostAlarm } from '../api/posts';
import { PostStatusActions } from '../components/actions/PostStatusActions';
import { XWebIntentCard } from '../components/actions/XWebIntentCard';
import { AlarmPanel } from '../components/alarm/AlarmPanel';
import { Toast, type ToastMessage, type ToastVariant } from '../components/common/Toast';
import { AttachmentsGrid } from '../components/preview/AttachmentsGrid';
import { PreviewEditor } from '../components/preview/PreviewEditor';
import { UrlAttachmentBox } from '../components/preview/UrlAttachmentBox';
import type { Post, PostStatus, UpsertAlarmPayload } from '../types/post';

const STATUS_LABEL: Record<PostStatus, string> = {
  pending: 'Chờ đăng',
  scheduled: 'Đã hẹn giờ',
  posted: 'Đã đăng',
  ignored: 'Bỏ qua',
};

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function PostDetailPage() {
  const { id } = useParams<{ id: string }>();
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

  useEffect(() => {
    if (!id) {
      setError('Thiếu mã bài viết.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    getPostById(id)
      .then((data) => {
        if (cancelled) return;
        setPost(data);
        setFinalContent(data.finalContent);
        setIncludeUrl(data.includeUrl);
        setCustomUrl(data.customUrl ?? '');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Không thể tải bài viết');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleSaveContent = useCallback(
    async (nextContent: string) => {
      if (!post) return;
      const updated = await updatePost(post.id, { final_content: nextContent });
      setPost(updated);
    },
    [post],
  );

  const handleSaveUrl = useCallback(
    async (payload: { include_url: boolean; custom_url: string | null }) => {
      if (!post) return;
      const updated = await updatePost(post.id, payload);
      setPost(updated);
    },
    [post],
  );

  const handleSaveAlarm = useCallback(
    async (payload: UpsertAlarmPayload) => {
      if (!post) return;
      const savedAlarm = await upsertPostAlarm(post.id, payload);
      setPost((prev) => {
        if (!prev) return prev;
        let nextStatus = prev.status;
        if (savedAlarm.isEnabled && prev.status === 'pending') {
          nextStatus = 'scheduled';
        } else if (!savedAlarm.isEnabled && prev.status === 'scheduled') {
          nextStatus = 'pending';
        }
        return {
          ...prev,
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
    },
    [post, showToast],
  );

  const handleUpdateStatus = useCallback(
    async (nextStatus: 'posted' | 'ignored') => {
      if (!post) return;
      try {
        const updated = await updatePost(post.id, { status: nextStatus });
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
    },
    [post, showToast],
  );

  if (loading) {
    return (
      <div className="container">
        <div className="card center-state">
          <Loader2 size={24} className="spin" />
          <span>Đang tải chi tiết bài viết...</span>
        </div>
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="container">
        <div className="card center-state">
          <p className="text-danger">{error ?? 'Không tìm thấy bài viết.'}</p>
          <Link to="/" className="btn">
            <ArrowLeft size={15} />
            Quay lại Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="page-header">
        <Link to="/" className="btn btn-sm">
          <ArrowLeft size={15} />
          Danh sách bài viết
        </Link>

        <div className="post-meta">
          <span className={`badge badge-${post.status}`}>{STATUS_LABEL[post.status]}</span>
          {post.isDuplicate && <span className="badge badge-duplicate">Nghi trùng lặp</span>}
          <span className="meta-item">
            <User size={14} />
            {post.authorName}
          </span>
          <span className="meta-item">
            <Calendar size={14} />
            {formatDateTime(post.createdAt)}
          </span>
        </div>
      </div>

      {post.isDuplicate && (
        <div className="alert alert-danger" style={{ marginBottom: 16 }} role="alert">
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
            onSave={handleSaveContent}
          />

          <UrlAttachmentBox
            includeUrl={includeUrl}
            customUrl={customUrl}
            onChange={({ includeUrl: nextInclude, customUrl: nextUrl }) => {
              setIncludeUrl(nextInclude);
              setCustomUrl(nextUrl);
            }}
            onSave={handleSaveUrl}
          />

          <AttachmentsGrid
            attachments={post.attachments ?? []}
            onNotify={(msg) => showToast(msg, 'info')}
          />
        </div>

        <div className="stack">
          <XWebIntentCard
            text={finalContent}
            includeUrl={includeUrl}
            customUrl={customUrl}
            attachmentCount={post.attachments?.length ?? 0}
            onOpened={() => showToast('Đã mở khung soạn thảo X trong tab mới.', 'info')}
          />

          <AlarmPanel
            alarm={post.alarm}
            authorMezonId={post.authorMezonId}
            authorName={post.authorName}
            onSave={handleSaveAlarm}
          />

          <PostStatusActions
            status={post.status}
            hasActiveAlarm={Boolean(post.alarm?.isEnabled)}
            postedAt={post.postedAt}
            onUpdateStatus={handleUpdateStatus}
          />
        </div>
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
