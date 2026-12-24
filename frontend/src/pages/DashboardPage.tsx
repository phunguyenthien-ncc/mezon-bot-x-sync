import {
  AlarmClock,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Image as ImageIcon,
  Inbox,
  Layers,
  Link2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient, buildMediaProxyUrl } from '../api/client';
import { DownloadAllButton } from '../components/DownloadAllButton';
import type { Post, PostStatus, QueuePostStatus } from '../types/post';
import { formatAlarmSchedule, formatDateTime, STATUS_LABELS } from '../utils/format';
import { isImageAttachment } from '../utils/imageClipboard';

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

const AVATAR_PALETTES = [
  { bg: '#e0e7ff', fg: '#3730a3' },
  { bg: '#ccfbf1', fg: '#115e59' },
  { bg: '#fef3c7', fg: '#92400e' },
  { bg: '#fce7f3', fg: '#9d174d' },
  { bg: '#dcfce7', fg: '#166534' },
  { bg: '#e0f2fe', fg: '#075985' },
];

function getAvatarStyle(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  const palette = AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
  const parts = name.trim().split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : name.slice(0, 2).toUpperCase();
  return { palette, initials: initials || '?' };
}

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
  const [statusCounts, setStatusCounts] = useState<{
    all: number;
    pending: number;
    scheduled: number;
    posted: number;
  }>({ all: 0, pending: 0, scheduled: 0, posted: 0 });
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

  const fetchCounts = useCallback(async () => {
    try {
      const [allRes, pendingRes, scheduledRes, postedRes] = await Promise.all([
        apiClient.listPosts({ limit: 1 }),
        apiClient.listPosts({ limit: 1, status: 'pending' }),
        apiClient.listPosts({ limit: 1, status: 'scheduled' }),
        apiClient.listPosts({ limit: 1, status: 'posted' }),
      ]);
      setStatusCounts({
        all: allRes.total,
        pending: pendingRes.total,
        scheduled: scheduledRes.total,
        posted: postedRes.total,
      });
    } catch {
      // Non-blocking stat refresh
    }
  }, []);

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
    void fetchCounts();
  }, [fetchCounts]);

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
        await Promise.all([fetchPosts(), fetchCounts()]);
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

  const handleRefresh = () => {
    void Promise.all([fetchPosts(), fetchCounts()]);
  };

  return (
    <div>
      <section className="studio-hero">
        <div className="studio-hero-inner">
          <div className="studio-hero-top">
            <div>
              <div className="studio-hero-badge">
                <Sparkles size={13} />
                Mezon → X Publishing Studio
              </div>
              <h1 className="studio-hero-title">Quản lý & đồng bộ bài đăng lên X</h1>
              <p className="studio-hero-subtitle">
                Mới nhất hiển thị trên cùng · Đang hiển thị <strong>{total}</strong> bài phù hợp từ
                các channel Mezon được kết nối.
              </p>
            </div>

            <button
              type="button"
              className="btn btn-glass"
              onClick={handleRefresh}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? 'spin' : undefined} />
              Làm mới
            </button>
          </div>

          <div className="workflow-strip" aria-label="Quy trình đăng bài">
            <span className="workflow-step">
              <span className="workflow-num">1</span> Thu thập từ Mezon
            </span>
            <span>→</span>
            <span className="workflow-step">
              <span className="workflow-num">2</span> Biên tập & Copy ảnh PNG
            </span>
            <span>→</span>
            <span className="workflow-step">
              <span className="workflow-num">3</span> Hẹn báo thức hoặc Đăng X Web Intent
            </span>
          </div>
        </div>
      </section>

      <div className="stats-strip" aria-label="Thống kê nhanh">
        <button
          type="button"
          className={`stat-tile${statusFilter === 'all' && !onlyDuplicates ? ' active' : ''}`}
          onClick={() => {
            setOnlyDuplicates(false);
            handleStatusChange('all');
          }}
        >
          <div>
            <span className="stat-label">Tổng bài viết</span>
            <span className="stat-value">{statusCounts.all}</span>
          </div>
          <span className="stat-icon" style={{ background: '#eef2ff', color: '#4f46e5' }}>
            <Layers size={17} />
          </span>
        </button>

        <button
          type="button"
          className={`stat-tile${statusFilter === 'pending' ? ' active' : ''}`}
          onClick={() => handleStatusChange('pending')}
        >
          <div>
            <span className="stat-label">Chờ đăng</span>
            <span className="stat-value">{statusCounts.pending}</span>
          </div>
          <span className="stat-icon" style={{ background: '#fef3c7', color: '#d97706' }}>
            <Clock size={17} />
          </span>
        </button>

        <button
          type="button"
          className={`stat-tile${statusFilter === 'scheduled' ? ' active' : ''}`}
          onClick={() => handleStatusChange('scheduled')}
        >
          <div>
            <span className="stat-label">Đã hẹn giờ</span>
            <span className="stat-value">{statusCounts.scheduled}</span>
          </div>
          <span className="stat-icon" style={{ background: '#e0e7ff', color: '#4f46e5' }}>
            <AlarmClock size={17} />
          </span>
        </button>

        <button
          type="button"
          className={`stat-tile${statusFilter === 'posted' ? ' active' : ''}`}
          onClick={() => handleStatusChange('posted')}
        >
          <div>
            <span className="stat-label">Đã đăng lên X</span>
            <span className="stat-value">{statusCounts.posted}</span>
          </div>
          <span className="stat-icon" style={{ background: '#dcfce7', color: '#16a34a' }}>
            <CheckCircle2 size={17} />
          </span>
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

          <label className={`dup-toggle-pill${onlyDuplicates ? ' active' : ''}`}>
            <input
              type="checkbox"
              checked={onlyDuplicates}
              onChange={(event) => handleDuplicateToggle(event.target.checked)}
            />
            <AlertTriangle size={14} />
            <span>Chỉ hiện nghi trùng lặp</span>
          </label>
        </div>

        <div className="search-wrap">
          <Search size={16} className="search-icon" />
          <input
            type="search"
            className="input search-input"
            placeholder="Tìm theo nội dung hoặc tên người đăng..."
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
          {searchInput && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setSearchInput('')}
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </section>

      {canShowQueueActions && (queuedPostsOnPage.length > 0 || selectedIds.length > 0) && (
        <section className="card bulk-bar" aria-label="Thao tác hàng loạt với queue">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {queuedPostsOnPage.length > 0 && (
              <label className="checkbox-label" style={{ fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={allQueuedOnPageSelected}
                  onChange={toggleSelectAllOnPage}
                />
                <span>Chọn tất cả trang này ({queuedPostsOnPage.length} bài trong queue)</span>
              </label>
            )}

            {selectedIds.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="badge badge-scheduled">Đã chọn {selectedIds.length}</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setSelectedIds([])}
                  disabled={deleting}
                >
                  Bỏ chọn
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => setConfirmMode('selected')}
                  disabled={deleting}
                >
                  <Trash2 size={13} /> Xóa đã chọn ({selectedIds.length})
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => setConfirmMode('all')}
            disabled={deleting || loading}
          >
            <Trash2 size={13} />{' '}
            {isQueueStatusFilter(statusFilter)
              ? `Xóa tất cả ${STATUS_LABELS[statusFilter]}`
              : 'Xóa toàn bộ queue'}
          </button>
        </section>
      )}

      {error && (
        <div className="alert alert-danger" style={{ marginBottom: 16 }} role="alert">
          <AlertTriangle size={16} />
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <span>{error}</span>
            <button type="button" className="btn btn-sm" onClick={handleRefresh}>
              Thử lại
            </button>
          </div>
        </div>
      )}

      {loading && posts.length === 0 ? (
        <div className="post-list" aria-busy="true">
          {[1, 2, 3].map((item) => (
            <div key={item} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="skeleton" style={{ width: 30, height: 30, borderRadius: 999 }} />
                  <div className="skeleton" style={{ width: 130, height: 16 }} />
                  <div className="skeleton" style={{ width: 72, height: 22, borderRadius: 999 }} />
                </div>
                <div className="skeleton" style={{ width: 96, height: 14 }} />
              </div>
              <div className="skeleton" style={{ width: '92%', height: 16 }} />
              <div className="skeleton" style={{ width: '68%', height: 16 }} />
            </div>
          ))}
        </div>
      ) : !loading && posts.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-icon">
            <Inbox size={24} />
          </div>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 16, color: 'var(--text)' }}>
            Chưa có bài viết nào phù hợp
          </p>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-muted)', maxWidth: 420 }}>
            Khi có tin nhắn mới trên channel Mezon được lắng nghe, bài viết sẽ tự động xuất hiện tại
            đây để bạn biên tập và đăng lên X.
          </p>
          {(statusFilter !== 'all' || onlyDuplicates || debouncedSearch) && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginTop: 6 }}
              onClick={() => {
                setStatusFilter('all');
                setOnlyDuplicates(false);
                setSearchInput('');
              }}
            >
              Xóa bộ lọc hiện tại
            </button>
          )}
        </div>
      ) : (
        <div className="post-list">
          {posts.map((post) => {
            const attachments = Array.isArray(post.attachments) ? post.attachments : [];
            const imageAttachments = attachments.filter(isImageAttachment);
            const previewText = (post.finalContent || post.rawContent || '').trim();
            const hasActiveAlarm = Boolean(post.alarm?.isEnabled);
            const queued = isQueuedPost(post);
            const isSelected = selectedSet.has(post.id);
            const avatar = getAvatarStyle(post.authorName || 'User');

            return (
              <article
                key={post.id}
                data-status={post.status}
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
                    {queued && (
                      <input
                        type="checkbox"
                        aria-label={`Chọn bài viết của ${post.authorName}`}
                        checked={isSelected}
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                        onChange={() => toggleSelectPost(post.id)}
                        style={{
                          cursor: 'pointer',
                          width: 16,
                          height: 16,
                          accentColor: 'var(--accent)',
                        }}
                      />
                    )}
                    <span
                      className="author-avatar"
                      style={{ background: avatar.palette.bg, color: avatar.palette.fg }}
                      aria-hidden="true"
                    >
                      {avatar.initials}
                    </span>
                    <strong style={{ fontSize: 14.5 }}>{post.authorName}</strong>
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

                <div className="post-card-body">
                  <p className="post-preview-text">
                    {previewText || (
                      <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                        (Bài viết chỉ có tệp đính kèm)
                      </span>
                    )}
                  </p>

                  {imageAttachments.length > 0 && (
                    <div className="post-thumb-strip" aria-hidden="true">
                      {imageAttachments.slice(0, 2).map((att, idx) => (
                        <img
                          key={`${att.url}-${idx}`}
                          src={buildMediaProxyUrl(att.url)}
                          alt=""
                          className="post-mini-thumb"
                          loading="lazy"
                        />
                      ))}
                      {imageAttachments.length > 2 && (
                        <span className="post-mini-more">+{imageAttachments.length - 2}</span>
                      )}
                    </div>
                  )}
                </div>

                {post.isDuplicate && post.duplicateOf && (
                  <div style={{ fontSize: 12, color: '#be123c' }}>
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
                      <span className="meta-chip" style={{ color: 'var(--accent)', fontWeight: 500 }}>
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
                    <span className="card-cta">
                      Xem & Đăng <ArrowRight size={13} />
                    </span>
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
              className="btn btn-sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
            >
              <ChevronLeft size={15} /> Trước
            </button>
            <button
              type="button"
              className="btn btn-sm"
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
            <h2 id="bulk-delete-title" className="modal-title">
              Xác nhận xóa bài viết trong queue
            </h2>
            <p className="modal-description">
              {confirmMode === 'all'
                ? `Bạn có chắc chắn muốn xóa toàn bộ bài viết đang ở queue${
                    isQueueStatusFilter(statusFilter) ? ` (${STATUS_LABELS[statusFilter]})` : ''
                  }? Hành động này không thể hoàn tác.`
                : `Bạn có chắc chắn muốn xóa ${selectedIds.length} bài viết đã chọn khỏi queue? Hành động này không thể hoàn tác.`}
            </p>
            <div className="modal-actions">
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
