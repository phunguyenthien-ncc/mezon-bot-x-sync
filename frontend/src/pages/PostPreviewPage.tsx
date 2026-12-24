import { AlertTriangle, AlarmClock, ArrowLeft, Image as ImageIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiClient, buildMediaProxyUrl } from '../api/client';
import { DownloadAllButton } from '../components/DownloadAllButton';
import { PreviewEditor } from '../components/preview/PreviewEditor';
import { UrlAttachmentBox } from '../components/preview/UrlAttachmentBox';
import type { Post, PostStatus } from '../types/post';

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
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 3000);
  };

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>Preview bài viết</h1>
          <span className={`badge badge-${post.status}`}>{STATUS_LABELS[post.status]}</span>
          {post.isDuplicate && (
            <span className="badge badge-duplicate">
              <AlertTriangle size={12} /> Nghi trùng lặp
            </span>
          )}
        </div>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          Tác giả: <strong>{post.authorName}</strong>
        </span>
      </div>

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
          {attachments.length > 0 && (
            <section className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <ImageIcon size={15} /> Đính kèm ({attachments.length})
                </span>
                <DownloadAllButton
                  attachments={attachments}
                  onComplete={({ succeeded, failed }) => {
                    showToast(
                      failed > 0
                        ? `Đã tải ${succeeded}/${attachments.length} tệp (${failed} lỗi)`
                        : `Đã tải xong ${succeeded} tệp đính kèm`,
                    );
                  }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
                {attachments.map((att, index) => (
                  <div
                    key={`${att.url}-${index}`}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      overflow: 'hidden',
                      background: 'var(--surface-muted)',
                    }}
                  >
                    <img
                      src={buildMediaProxyUrl(att.url)}
                      alt={att.filename}
                      style={{ width: '100%', height: 110, objectFit: 'cover', display: 'block' }}
                      loading="lazy"
                    />
                    <div
                      style={{
                        padding: '6px 8px',
                        fontSize: 12,
                        color: 'var(--text-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={att.filename}
                    >
                      {att.filename}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 15 }}>
            <AlarmClock size={16} /> Thông tin lịch hẹn & Thao tác
          </div>
          {post.alarm ? (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Giờ báo thức: <strong>{post.alarm.alarmTime}</strong> ({post.alarm.timezone}) —{' '}
              {post.alarm.isEnabled ? 'Đang bật' : 'Đang tắt'}
            </div>
          ) : (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Chưa thiết lập báo thức.</div>
          )}
        </aside>
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
