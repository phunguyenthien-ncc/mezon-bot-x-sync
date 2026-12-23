import {
  AlarmClock,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Image as ImageIcon,
  Link2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../api/client';
import { DownloadAllButton } from '../components/DownloadAllButton';
import type { Post, PostStatus } from '../types/post';
import { formatAlarmSchedule, formatDateTime, STATUS_LABELS } from '../utils/format';

type StatusFilter = 'all' | PostStatus;

const STATUS_TABS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'pending', label: STATUS_LABELS.pending },
  { value: 'scheduled', label: STATUS_LABELS.scheduled },
  { value: 'posted', label: STATUS_LABELS.posted },
  { value: 'ignored', label: STATUS_LABELS.ignored },
];

const PAGE_LIMIT = 15;

export function DashboardPage() {
  const navigate = useNavigate();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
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
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchPosts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.listPosts({
        page,
        limit: PAGE_LIMIT,
        status: statusFilter === 'all' ? undefined : statusFilter,
        isDuplicate: onlyDuplicates ? true : undefined,
        search: debouncedSearch || undefined,
      });
      setPosts(response.items);
      setTotal(response.total);
      setTotalPages(response.totalPages);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách bài viết');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, onlyDuplicates, debouncedSearch]);

  useEffect(() => {
    void fetchPosts();
  }, [fetchPosts]);

  const handleStatusChange = (next: StatusFilter) => {
    setStatusFilter(next);
    setPage(1);
  };

  const handleDuplicateToggle = (checked: boolean) => {
    setOnlyDuplicates(checked);
    setPage(1);
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 16,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>Bài viết từ Mezon</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            Mới nhất hiển thị trên cùng · Tổng cộng <strong>{total}</strong> bài viết
          </p>
        </div>

        <button
          type="button"
          className="btn"
          onClick={() => void fetchPosts()}
          disabled={loading}
        >
          <RefreshCw size={15} /> Làm mới
        </button>
      </div>

      <section className="card filter-bar">
        <div className="filter-row">
          <div className="status-tabs" role="tablist" aria-label="Lọc theo trạng thái">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.value}
                className={`tab-btn${statusFilter === tab.value ? ' active' : ''}`}
                onClick={() => handleStatusChange(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 13,
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <input
              type="checkbox"
              checked={onlyDuplicates}
              onChange={(event) => handleDuplicateToggle(event.target.checked)}
            />
            <span>Chỉ hiện bài nghi trùng lặp</span>
          </label>
        </div>

        <div style={{ position: 'relative' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: 12,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="search"
            className="input"
            style={{ paddingLeft: 36 }}
            placeholder="Tìm theo nội dung hoặc tên người đăng..."
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
      </section>

      {error && (
        <div className="card" style={{ borderColor: '#fecaca', background: '#fef2f2', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ color: 'var(--danger)', fontSize: 14 }}>{error}</span>
            <button type="button" className="btn" onClick={() => void fetchPosts()}>
              Thử lại
            </button>
          </div>
        </div>
      )}

      {loading && posts.length === 0 ? (
        <div className="card" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 36 }}>
          Đang tải danh sách bài viết...
        </div>
      ) : !loading && posts.length === 0 ? (
        <div className="card" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 40 }}>
          <p style={{ margin: '0 0 6px', fontWeight: 600, color: 'var(--text)' }}>
            Chưa có bài viết nào phù hợp
          </p>
          <p style={{ margin: 0, fontSize: 13 }}>
            Khi có tin nhắn mới trên channel Mezon được lắng nghe, bài viết sẽ tự động xuất hiện tại đây.
          </p>
        </div>
      ) : (
        <div className="post-list">
          {posts.map((post) => {
            const attachments = Array.isArray(post.attachments) ? post.attachments : [];
            const previewText = (post.finalContent || post.rawContent || '').trim();
            const hasActiveAlarm = Boolean(post.alarm?.isEnabled);

            return (
              <article
                key={post.id}
                className="card post-card"
                onClick={() => navigate(`/posts/${post.id}`)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    navigate(`/posts/${post.id}`);
                  }
                }}
                tabIndex={0}
                role="button"
              >
                <div className="post-card-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 15 }}>{post.authorName}</strong>
                    <span className={`badge badge-${post.status}`}>
                      {STATUS_LABELS[post.status]}
                    </span>
                    {post.isDuplicate && (
                      <span
                        className="badge badge-duplicate"
                        title={
                          post.duplicateOf
                            ? `Giống bài của ${post.duplicateOf.authorName} (${formatDateTime(post.duplicateOf.createdAt)})`
                            : 'Nội dung trùng lặp với bài đã lưu trước đó'
                        }
                      >
                        <AlertTriangle size={12} /> Nghi trùng lặp
                      </span>
                    )}
                  </div>

                  <span className="meta-chip" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    <Clock size={13} /> {formatDateTime(post.createdAt)}
                  </span>
                </div>

                <p className="post-preview-text">
                  {previewText || (
                    <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      (Bài viết chỉ có tệp đính kèm)
                    </span>
                  )}
                </p>

                {post.isDuplicate && post.duplicateOf && (
                  <div style={{ fontSize: 12, color: '#991b1b' }}>
                    Trùng nội dung với bài của <strong>{post.duplicateOf.authorName}</strong> lúc{' '}
                    {formatDateTime(post.duplicateOf.createdAt)}
                  </div>
                )}

                <div className="post-meta-row">
                  <div className="meta-chips">
                    <span className="meta-chip">
                      <ImageIcon size={14} />
                      {attachments.length > 0 ? `${attachments.length} tệp đính kèm` : 'Không có ảnh'}
                    </span>

                    {post.alarm && (
                      <span
                        className="meta-chip"
                        style={{
                          color: hasActiveAlarm ? 'var(--accent)' : 'var(--text-muted)',
                          fontWeight: hasActiveAlarm ? 600 : 400,
                        }}
                      >
                        <AlarmClock size={14} />
                        {formatAlarmSchedule(post.alarm)}
                        {!hasActiveAlarm ? ' (đã tắt)' : ''}
                      </span>
                    )}

                    {post.includeUrl && post.customUrl && (
                      <span className="meta-chip" style={{ color: 'var(--accent)' }}>
                        <Link2 size={14} /> Kèm URL
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <DownloadAllButton
                      attachments={attachments}
                      compact
                      stopPropagation
                      onComplete={({ succeeded, failed }) => {
                        showToast(
                          failed > 0
                            ? `Đã tải ${succeeded}/${attachments.length} tệp (${failed} lỗi)`
                            : `Đã tải xong ${succeeded} tệp đính kèm`,
                        );
                      }}
                    />
                    <span style={{ fontWeight: 500, color: 'var(--accent)' }}>Xem & Đăng →</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="pagination-bar">
          <span>
            Trang <strong>{page}</strong> / {totalPages}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
            >
              <ChevronLeft size={15} /> Trước
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
            >
              Sau <ChevronRight size={15} />
            </button>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
