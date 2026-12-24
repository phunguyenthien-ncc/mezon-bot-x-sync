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
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../api/client';
import { DownloadAllButton } from '../components/DownloadAllButton';
import type { Post, PostStatus, QueuePostStatus } from '../types/post';
import { formatAlarmSchedule, formatDateTime, STATUS_LABELS } from '../utils/format';

type StatusFilter = 'all' | PostStatus;

const isQueuedPost = (post: Post): boolean =>
  post.status === 'pending' || post.status === 'scheduled';

const isQueueStatusFilter = (status: StatusFilter): status is QueuePostStatus =>
  status === 'pending' || status === 'scheduled';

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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmMode, setConfirmMode] = useState<'selected' | 'all' | null>(null);
  const [deleting, setDeleting] = useState(false);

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

  useEffect(() => {
    setSelectedIds([]);
  }, [page, statusFilter, onlyDuplicates, debouncedSearch]);

  const queuedPostsOnPage = useMemo(() => posts.filter(isQueuedPost), [posts]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allQueuedOnPageSelected =
    queuedPostsOnPage.length > 0 && queuedPostsOnPage.every((p) => selectedSet.has(p.id));
  const canShowQueueActions =
    statusFilter === 'all' || statusFilter === 'pending' || statusFilter === 'scheduled';

  const toggleSelectPost = (postId: string) => {
    setSelectedIds((prev) =>
      prev.includes(postId) ? prev.filter((id) => id !== postId) : [...prev, postId],
    );
  };

  const toggleSelectAllOnPage = () => {
    if (allQueuedOnPageSelected) {
      const pageIds = new Set(queuedPostsOnPage.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const p of queuedPostsOnPage) {
          next.add(p.id);
        }
        return Array.from(next);
      });
    }
  };

  const handleBulkDeleteConfirm = async () => {
    if (!confirmMode) return;
    setDeleting(true);
    try {
      const payload =
        confirmMode === 'all'
          ? {
              all: true,
              status: isQueueStatusFilter(statusFilter) ? statusFilter : undefined,
            }
          : { ids: selectedIds };

      const result = await apiClient.bulkDeleteQueuePosts(payload);
      setConfirmMode(null);
      setSelectedIds([]);
      showToast(
        result.deletedCount > 0
          ? `Đã xóa ${result.deletedCount} bài viết khỏi queue`
          : 'Không có bài viết nào trong queue để xóa',
      );
      if (page > 1 && (confirmMode === 'all' || selectedIds.length >= posts.length)) {
        setPage(1);
      } else {
        await fetchPosts();
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Xóa hàng loạt thất bại');
    } finally {
      setDeleting(false);
    }
  };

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

      {canShowQueueActions && (queuedPostsOnPage.length > 0 || selectedIds.length > 0) && (
        <section className="card bulk-bar" aria-label="Thao tác hàng loạt với queue">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {queuedPostsOnPage.length > 0 && (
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
                  checked={allQueuedOnPageSelected}
                  onChange={toggleSelectAllOnPage}
                />
                <span>Chọn tất cả ở trang này ({queuedPostsOnPage.length} bài trong queue)</span>
              </label>
            )}

            {selectedIds.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  Đã chọn {selectedIds.length} bài
                </span>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '5px 10px', fontSize: 13 }}
                  onClick={() => setSelectedIds([])}
                  disabled={deleting}
                >
                  Bỏ chọn
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  style={{ padding: '5px 10px', fontSize: 13 }}
                  onClick={() => setConfirmMode('selected')}
                  disabled={deleting}
                >
                  <Trash2 size={14} /> Xóa đã chọn ({selectedIds.length})
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-danger"
            style={{ padding: '6px 12px', fontSize: 13 }}
            onClick={() => setConfirmMode('all')}
            disabled={deleting || loading}
          >
            <Trash2 size={14} />{' '}
            {isQueueStatusFilter(statusFilter)
              ? `Xóa tất cả ${STATUS_LABELS[statusFilter]}`
              : 'Xóa toàn bộ queue'}
          </button>
        </section>
      )}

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
            const queued = isQueuedPost(post);
            const isSelected = selectedSet.has(post.id);

            return (
              <article
                key={post.id}
                className={`card post-card${isSelected ? ' selected' : ''}`}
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
                    {queued && (
                      <input
                        type="checkbox"
                        aria-label={`Chọn bài viết của ${post.authorName}`}
                        checked={isSelected}
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                        onChange={() => toggleSelectPost(post.id)}
                        style={{ cursor: 'pointer', width: 16, height: 16 }}
                      />
                    )}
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
      {confirmMode && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-delete-title"
          onClick={() => {
            if (!deleting) setConfirmMode(null);
          }}
        >
          <div className="modal-dialog" onClick={(event) => event.stopPropagation()}>
            <h2 id="bulk-delete-title" style={{ margin: '0 0 8px', fontSize: 18 }}>
              Xác nhận xóa bài viết trong queue
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--text-muted)' }}>
              {confirmMode === 'all'
                ? `Bạn có chắc chắn muốn xóa toàn bộ bài viết đang ở queue${
                    isQueueStatusFilter(statusFilter) ? ` (${STATUS_LABELS[statusFilter]})` : ''
                  }? Hành động này không thể hoàn tác.`
                : `Bạn có chắc chắn muốn xóa ${selectedIds.length} bài viết đã chọn khỏi queue? Hành động này không thể hoàn tác.`}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmMode(null)}
                disabled={deleting}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void handleBulkDeleteConfirm()}
                disabled={deleting}
              >
                <Trash2 size={14} /> {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
