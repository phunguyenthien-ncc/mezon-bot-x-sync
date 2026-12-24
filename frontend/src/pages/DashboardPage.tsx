import {
  AlarmClock,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Link2,
  Paperclip,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../api/client';
import { DownloadAllButton } from '../components/DownloadAllButton';
import type {
  Post,
  PostSortOption,
  PostStatus,
  PostStatusCounts,
  QueuePostStatus,
} from '../types/post';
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

const SORT_OPTIONS: Array<{ value: PostSortOption; label: string; hint: string }> = [
  {
    value: 'priority',
    label: 'Ưu tiên chờ đăng (mới nhất)',
    hint: 'Chờ đăng → Đã hẹn giờ → Đã đăng → Bỏ qua (mới nhất trên cùng)',
  },
  {
    value: 'priority_oldest',
    label: 'Ưu tiên chờ đăng (cũ nhất / FIFO)',
    hint: 'Chờ đăng → Đã hẹn giờ (cũ nhất lên trước để xử lý dần)',
  },
  {
    value: 'newest',
    label: 'Thời gian: Mới nhất',
    hint: 'Tất cả bài mới nhất hiển thị trên cùng',
  },
  {
    value: 'oldest',
    label: 'Thời gian: Cũ nhất',
    hint: 'Tất cả bài cũ nhất hiển thị trên cùng',
  },
  {
    value: 'author_asc',
    label: 'Tác giả (A → Z)',
    hint: 'Sắp xếp theo tên tác giả tăng dần',
  },
  {
    value: 'author_desc',
    label: 'Tác giả (Z → A)',
    hint: 'Sắp xếp theo tên tác giả giảm dần',
  },
];

const PAGE_LIMIT = 20;

const AVATAR_PALETTE = [
  { bg: '#dbeafe', fg: '#1d4ed8' },
  { bg: '#fef3c7', fg: '#b45309' },
  { bg: '#dcfce7', fg: '#15803d' },
  { bg: '#ede9fe', fg: '#6d28d9' },
  { bg: '#fce7f3', fg: '#be185d' },
  { bg: '#e0f2fe', fg: '#0369a1' },
];

function getAuthorAvatarStyle(name: string): { bg: string; fg: string } {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function getAuthorInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return trimmed.charAt(0).toUpperCase();
}

export function DashboardPage() {
  const navigate = useNavigate();
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<PostSortOption>('priority');
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [statusCounts, setStatusCounts] = useState<PostStatusCounts | null>(null);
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
        sort: sortBy,
      });
      setPosts(response.items);
      setTotal(response.total);
      setTotalPages(response.totalPages);
      setStatusCounts(response.statusCounts ?? null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách bài viết');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, onlyDuplicates, debouncedSearch, sortBy]);

  useEffect(() => {
    void fetchPosts();
  }, [fetchPosts]);

  useEffect(() => {
    setSelectedIds([]);
  }, [page, statusFilter, onlyDuplicates, debouncedSearch, sortBy]);

  const queuedPostsOnPage = useMemo(() => posts.filter(isQueuedPost), [posts]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedQueuedCountOnPage = useMemo(
    () => queuedPostsOnPage.filter((p) => selectedSet.has(p.id)).length,
    [queuedPostsOnPage, selectedSet],
  );
  const allQueuedOnPageSelected =
    queuedPostsOnPage.length > 0 && selectedQueuedCountOnPage === queuedPostsOnPage.length;
  const someQueuedOnPageSelected =
    selectedQueuedCountOnPage > 0 && !allQueuedOnPageSelected;
  const canShowQueueActions =
    statusFilter === 'all' || statusFilter === 'pending' || statusFilter === 'scheduled';

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someQueuedOnPageSelected;
    }
  }, [someQueuedOnPageSelected]);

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
          ? `Đã xóa ${result.deletedCount} bài viết khỏi danh sách chờ`
          : 'Không có bài viết chờ đăng nào để xóa',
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

  const handleSortChange = (next: PostSortOption) => {
    setSortBy(next);
    setPage(1);
  };

  const handleDuplicateToggle = (checked: boolean) => {
    setOnlyDuplicates(checked);
    setPage(1);
  };

  const toggleColumnSort = (column: 'status' | 'author' | 'time') => {
    if (column === 'status') {
      handleSortChange(sortBy === 'priority' ? 'priority_oldest' : 'priority');
      return;
    }
    if (column === 'author') {
      handleSortChange(sortBy === 'author_asc' ? 'author_desc' : 'author_asc');
      return;
    }
    handleSortChange(sortBy === 'newest' ? 'oldest' : 'newest');
  };

  const currentSortMeta =
    SORT_OPTIONS.find((opt) => opt.value === sortBy) ?? SORT_OPTIONS[0];
  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_LIMIT + 1;
  const rangeEnd = Math.min(page * PAGE_LIMIT, total);
  const pendingCount = statusCounts?.pending ?? 0;
  const scheduledCount = statusCounts?.scheduled ?? 0;

  return (
    <div>
      <div className="dashboard-header">
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>Danh sách bài viết từ Mezon</h1>
          <p className="dashboard-subtitle">
            <span>{currentSortMeta.hint}</span>
            {statusCounts && (pendingCount > 0 || scheduledCount > 0) && (
              <>
                {' · '}
                <strong style={{ color: '#92400e' }}>{pendingCount} chờ đăng</strong>
                {scheduledCount > 0 && (
                  <>
                    {' · '}
                    <strong style={{ color: '#1e40af' }}>{scheduledCount} đã hẹn giờ</strong>
                  </>
                )}
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          className="btn"
          onClick={() => void fetchPosts()}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'spin' : undefined} /> Làm mới
        </button>
      </div>

      <section className="card filter-bar">
        <div className="filter-row">
          <div className="status-tabs" role="tablist" aria-label="Lọc theo trạng thái">
            {STATUS_TABS.map((tab) => {
              const count = statusCounts ? statusCounts[tab.value] : undefined;
              const isActive = statusFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`tab-btn${isActive ? ' active' : ''}`}
                  onClick={() => handleStatusChange(tab.value)}
                >
                  <span>{tab.label}</span>
                  {count !== undefined && (
                    <span className={`tab-count${isActive ? ' active' : ''}`}>{count}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="sort-control">
            <ArrowUpDown size={14} className="text-muted" aria-hidden="true" />
            <label htmlFor="posts-sort-select" className="sort-label">
              Sắp xếp:
            </label>
            <select
              id="posts-sort-select"
              className="select sort-select"
              value={sortBy}
              onChange={(event) => handleSortChange(event.target.value as PostSortOption)}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="filter-search-row">
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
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
              placeholder="Tìm theo nội dung hoặc tên tác giả..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>

          <label className="duplicate-filter-toggle">
            <input
              type="checkbox"
              checked={onlyDuplicates}
              onChange={(event) => handleDuplicateToggle(event.target.checked)}
            />
            <span>Chỉ hiện bài nghi trùng lặp</span>
          </label>
        </div>
      </section>

      {canShowQueueActions && (queuedPostsOnPage.length > 0 || selectedIds.length > 0) && (
        <section className="card bulk-bar" aria-label="Thao tác hàng loạt bài chờ đăng">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {selectedIds.length > 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  Đã chọn {selectedIds.length} bài chờ đăng
                </span>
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
                  <Trash2 size={14} /> Xóa đã chọn ({selectedIds.length})
                </button>
              </div>
            ) : (
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Chọn các dòng <strong>Chờ đăng / Đã hẹn giờ</strong> để xóa nhanh ({queuedPostsOnPage.length} bài trên trang này)
              </span>
            )}
          </div>

          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => setConfirmMode('all')}
            disabled={deleting || loading}
          >
            <Trash2 size={14} />{' '}
            {isQueueStatusFilter(statusFilter)
              ? `Xóa tất cả ${STATUS_LABELS[statusFilter]}`
              : 'Xóa tất cả bài chờ đăng'}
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
        <div className="card" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 40 }}>
          Đang tải danh sách bài viết...
        </div>
      ) : !loading && posts.length === 0 ? (
        <div className="card" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 44 }}>
          <p style={{ margin: '0 0 6px', fontWeight: 600, color: 'var(--text)' }}>
            Chưa có bài viết nào phù hợp
          </p>
          <p style={{ margin: 0, fontSize: 13 }}>
            Khi có tin nhắn mới trên channel Mezon được lắng nghe, bài viết sẽ tự động xuất hiện tại đây.
          </p>
        </div>
      ) : (
        <section className="sheet-card" aria-label="Bảng danh sách bài viết">
          <div className="sheet-scroll">
            <table className="posts-sheet">
              <thead>
                <tr>
                  <th className="col-check">
                    {canShowQueueActions && queuedPostsOnPage.length > 0 ? (
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        aria-label="Chọn tất cả bài chờ đăng trên trang này"
                        checked={allQueuedOnPageSelected}
                        onChange={toggleSelectAllOnPage}
                        style={{ cursor: 'pointer', width: 15, height: 15 }}
                      />
                    ) : null}
                  </th>
                  <th className="col-status">
                    <button
                      type="button"
                      className={`sheet-sort-btn${
                        sortBy === 'priority' || sortBy === 'priority_oldest' ? ' active' : ''
                      }`}
                      onClick={() => toggleColumnSort('status')}
                      title="Sắp xếp ưu tiên theo trạng thái chờ đăng"
                    >
                      <span>Trạng thái</span>
                      {sortBy === 'priority' ? (
                        <ArrowDown size={13} />
                      ) : sortBy === 'priority_oldest' ? (
                        <ArrowUp size={13} />
                      ) : (
                        <ArrowUpDown size={13} className="sort-icon-muted" />
                      )}
                    </button>
                  </th>
                  <th className="col-content">Nội dung</th>
                  <th className="col-author">
                    <button
                      type="button"
                      className={`sheet-sort-btn${
                        sortBy === 'author_asc' || sortBy === 'author_desc' ? ' active' : ''
                      }`}
                      onClick={() => toggleColumnSort('author')}
                      title="Sắp xếp theo tên tác giả"
                    >
                      <span>Tác giả</span>
                      {sortBy === 'author_asc' ? (
                        <ArrowUp size={13} />
                      ) : sortBy === 'author_desc' ? (
                        <ArrowDown size={13} />
                      ) : (
                        <ArrowUpDown size={13} className="sort-icon-muted" />
                      )}
                    </button>
                  </th>
                  <th className="col-attachments">Đính kèm</th>
                  <th className="col-alarm">Lịch nhắc</th>
                  <th className="col-time">
                    <button
                      type="button"
                      className={`sheet-sort-btn${
                        sortBy === 'newest' || sortBy === 'oldest' ? ' active' : ''
                      }`}
                      onClick={() => toggleColumnSort('time')}
                      title="Sắp xếp theo thời gian tạo"
                    >
                      <span>Thời gian</span>
                      {sortBy === 'newest' ? (
                        <ArrowDown size={13} />
                      ) : sortBy === 'oldest' ? (
                        <ArrowUp size={13} />
                      ) : (
                        <ArrowUpDown size={13} className="sort-icon-muted" />
                      )}
                    </button>
                  </th>
                  <th className="col-action">Thao tác</th>
                </tr>
              </thead>

              <tbody>
                {posts.map((post) => {
                  const attachments = Array.isArray(post.attachments) ? post.attachments : [];
                  const previewText = (post.finalContent || post.rawContent || '').trim();
                  const hasActiveAlarm = Boolean(post.alarm?.isEnabled);
                  const queued = isQueuedPost(post);
                  const isSelected = selectedSet.has(post.id);
                  const avatarStyle = getAuthorAvatarStyle(post.authorName);

                  return (
                    <tr
                      key={post.id}
                      className={`sheet-row sheet-row-${post.status}${isSelected ? ' selected' : ''}`}
                      onClick={() => navigate(`/posts/${post.id}`)}
                      onKeyDown={(event) => {
                        if (
                          event.target === event.currentTarget &&
                          (event.key === 'Enter' || event.key === ' ')
                        ) {
                          event.preventDefault();
                          navigate(`/posts/${post.id}`);
                        }
                      }}
                      tabIndex={0}
                    >
                      <td
                        className="col-check"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {queued ? (
                          <input
                            type="checkbox"
                            aria-label={`Chọn bài viết của ${post.authorName}`}
                            checked={isSelected}
                            onChange={() => toggleSelectPost(post.id)}
                            style={{ cursor: 'pointer', width: 15, height: 15 }}
                          />
                        ) : (
                          <span className="sheet-empty-dash" aria-hidden="true">
                            ·
                          </span>
                        )}
                      </td>

                      <td className="col-status">
                        <div className="sheet-status-cell">
                          <span className={`badge badge-${post.status}`}>
                            <span className={`status-dot status-dot-${post.status}`} />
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
                              <AlertTriangle size={11} /> Trùng lặp
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="col-content">
                        <div className="sheet-content-cell">
                          <p
                            className="sheet-content-text"
                            title={previewText || 'Bài viết chỉ có tệp đính kèm'}
                          >
                            {previewText || (
                              <span className="sheet-italic-muted">
                                (Bài viết chỉ có tệp đính kèm)
                              </span>
                            )}
                          </p>
                          {((post.includeUrl && post.customUrl) ||
                            (post.isDuplicate && post.duplicateOf)) && (
                            <div className="sheet-content-tags">
                              {post.includeUrl && post.customUrl && (
                                <span
                                  className="sheet-mini-tag sheet-mini-tag-url"
                                  title={post.customUrl}
                                >
                                  <Link2 size={11} /> Kèm URL
                                </span>
                              )}
                              {post.isDuplicate && post.duplicateOf && (
                                <span className="sheet-mini-tag sheet-mini-tag-dup">
                                  Trùng bài của {post.duplicateOf.authorName}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="col-author">
                        <div className="sheet-author-cell" title={post.authorName}>
                          <span
                            className="author-avatar"
                            style={{ background: avatarStyle.bg, color: avatarStyle.fg }}
                            aria-hidden="true"
                          >
                            {getAuthorInitial(post.authorName)}
                          </span>
                          <span className="sheet-author-name">{post.authorName}</span>
                        </div>
                      </td>

                      <td className="col-attachments">
                        {attachments.length > 0 ? (
                          <div className="sheet-attach-cell">
                            <span
                              className="attach-count-pill"
                              title={`${attachments.length} tệp đính kèm`}
                            >
                              <Paperclip size={12} />
                              {attachments.length} tệp
                            </span>
                            <DownloadAllButton
                              attachments={attachments}
                              iconOnly
                              stopPropagation
                              onComplete={({ succeeded, failed }) => {
                                showToast(
                                  failed > 0
                                    ? `Đã tải ${succeeded}/${attachments.length} tệp (${failed} lỗi)`
                                    : `Đã tải xong ${succeeded} tệp đính kèm`,
                                );
                              }}
                            />
                          </div>
                        ) : (
                          <span className="sheet-empty-dash">—</span>
                        )}
                      </td>

                      <td className="col-alarm">
                        {post.alarm ? (
                          <span
                            className={`sheet-alarm-pill${hasActiveAlarm ? ' active' : ''}`}
                            title={
                              hasActiveAlarm
                                ? `Báo thức đang bật: ${formatAlarmSchedule(post.alarm)}`
                                : `Báo thức đã tắt: ${formatAlarmSchedule(post.alarm)}`
                            }
                          >
                            <AlarmClock size={12} />
                            <span>
                              {formatAlarmSchedule(post.alarm)}
                              {!hasActiveAlarm ? ' (tắt)' : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="sheet-empty-dash">—</span>
                        )}
                      </td>

                      <td className="col-time">
                        <div className="sheet-time-cell">
                          <span className="sheet-time-primary">
                            {formatDateTime(post.createdAt)}
                          </span>
                          {post.postedAt && (
                            <span className="sheet-time-posted" title="Thời điểm đánh dấu đã đăng">
                              Đăng: {formatDateTime(post.postedAt)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td
                        className="col-action"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          className={`btn btn-sm ${queued ? 'btn-accent' : ''}`}
                          onClick={() => navigate(`/posts/${post.id}`)}
                        >
                          {queued ? 'Xem & Đăng' : 'Chi tiết'}
                          <ArrowRight size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="sheet-footer">
            <span>
              Hiển thị <strong>{rangeStart}–{rangeEnd}</strong> / <strong>{total}</strong> bài viết
            </span>

            {totalPages > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span>
                  Trang <strong>{page}</strong> / {totalPages}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1 || loading}
                  >
                    <ChevronLeft size={14} /> Trước
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages || loading}
                  >
                    Sau <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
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
              Xác nhận xóa bài viết chờ đăng
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--text-muted)' }}>
              {confirmMode === 'all'
                ? `Bạn có chắc chắn muốn xóa tất cả bài viết đang chờ đăng${
                    isQueueStatusFilter(statusFilter) ? ` (${STATUS_LABELS[statusFilter]})` : ''
                  }? Hành động này không thể hoàn tác.`
                : `Bạn có chắc chắn muốn xóa ${selectedIds.length} bài viết đã chọn? Hành động này không thể hoàn tác.`}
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
