import {
  AlarmClock,
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Globe,
  Inbox,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient } from '../api/client';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { Toast, type ToastMessage, type ToastVariant } from '../components/common/Toast';
import { BulkScheduleModal } from '../components/dashboard/BulkScheduleModal';
import { FloatingBulkActions } from '../components/dashboard/FloatingBulkActions';
import { PostGridItem, PostListItem } from '../components/dashboard/PostCard';
import { EmptyState } from '../components/ui/EmptyState';
import { PUBLICATION_STATUS_LABELS } from '../components/ui/PlatformPublicationBadges';
import { PostGridSkeleton, PostListSkeleton } from '../components/ui/Skeleton';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  Post,
  PostPlatformFilter,
  PostSortOption,
  PostStatus,
  PublicationStatus,
  QueuePostStatus,
  SocialPlatform,
} from '../types/post';
import { STATUS_LABELS } from '../utils/format';

type StatusFilter = 'all' | PostStatus;
type PubStatusFilter = 'all' | PublicationStatus;
type ViewMode = 'list' | 'grid';

const PLATFORM_FILTER_OPTIONS: Array<{ value: PostPlatformFilter; label: string }> = [
  { value: 'all', label: 'Tất cả nền tảng' },
  { value: 'x', label: 'X' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'threads', label: 'Threads' },
];

const PUB_STATUS_FILTER_OPTIONS: Array<{ value: PubStatusFilter; label: string }> = [
  { value: 'all', label: 'Mọi trạng thái MXH' },
  { value: 'pending', label: PUBLICATION_STATUS_LABELS.pending },
  { value: 'approved', label: PUBLICATION_STATUS_LABELS.approved },
  { value: 'publishing', label: PUBLICATION_STATUS_LABELS.publishing },
  { value: 'published', label: PUBLICATION_STATUS_LABELS.published },
  { value: 'failed', label: PUBLICATION_STATUS_LABELS.failed },
];

const VIEW_STORAGE_KEY = 'mezon-x-sync-dashboard-view';
const PAGE_LIMIT = 15;

const SORT_OPTIONS: Array<{ value: PostSortOption; label: string }> = [
  { value: 'priority', label: 'Ưu tiên chờ đăng (Mới nhất)' },
  { value: 'priority_oldest', label: 'Ưu tiên chờ đăng (Cũ nhất)' },
  { value: 'newest', label: 'Mới nhất trước' },
  { value: 'oldest', label: 'Cũ nhất trước' },
  { value: 'author_asc', label: 'Tác giả A → Z' },
  { value: 'author_desc', label: 'Tác giả Z → A' },
];

const isQueuedPost = (post: Post): boolean =>
  post.status === 'pending' || post.status === 'scheduled';

const isSelectablePost = (post: Post): boolean => post.status !== 'ignored';

const isQueueStatusFilter = (status: StatusFilter): status is QueuePostStatus =>
  status === 'pending' || status === 'scheduled';

const STATUS_TABS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'pending', label: STATUS_LABELS.pending },
  { value: 'scheduled', label: STATUS_LABELS.scheduled },
  { value: 'posted', label: STATUS_LABELS.posted },
  { value: 'ignored', label: STATUS_LABELS.ignored },
];

function parseStatusParam(raw: string | null): StatusFilter {
  if (raw === 'pending' || raw === 'scheduled' || raw === 'posted' || raw === 'ignored') {
    return raw;
  }
  return 'all';
}

function parsePlatformParam(raw: string | null): PostPlatformFilter {
  if (raw === 'x' || raw === 'facebook' || raw === 'threads') {
    return raw;
  }
  return 'all';
}

function parsePubStatusParam(raw: string | null): PubStatusFilter {
  if (
    raw === 'pending' ||
    raw === 'approved' ||
    raw === 'publishing' ||
    raw === 'published' ||
    raw === 'failed'
  ) {
    return raw;
  }
  return 'all';
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { counts, refreshCounts, refreshNonce, triggerRefresh } = useWorkspace();

  const statusFilter = parseStatusParam(searchParams.get('status'));
  const onlyDuplicates = searchParams.get('duplicate') === 'true';
  const platformFilter = parsePlatformParam(searchParams.get('platform'));
  const pubStatusFilter = parsePubStatusParam(searchParams.get('pubStatus'));

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'list';
    return window.localStorage.getItem(VIEW_STORAGE_KEY) === 'grid' ? 'grid' : 'list';
  });
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState<PostSortOption>('priority');
  const [page, setPage] = useState(1);

  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmMode, setConfirmMode] = useState<'selected' | 'all' | null>(null);
  const [pendingDuplicateDelete, setPendingDuplicateDelete] = useState<Post | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkScheduleOpen, setBulkScheduleOpen] = useState(false);
  const [bulkScheduling, setBulkScheduling] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((text: string, variant: ToastVariant = 'info') => {
    setToast({ id: Date.now(), text, variant });
  }, []);

  const handleCloseToast = useCallback(() => {
    setToast(null);
  }, []);

  const updateViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    window.localStorage.setItem(VIEW_STORAGE_KEY, mode);
  };

  const setFilters = (
    nextStatus: StatusFilter,
    nextDup: boolean,
    nextPlatform: PostPlatformFilter = platformFilter,
    nextPubStatus: PubStatusFilter = pubStatusFilter,
  ) => {
    const next = new URLSearchParams();
    if (nextStatus !== 'all') next.set('status', nextStatus);
    if (nextDup) next.set('duplicate', 'true');
    if (nextPlatform !== 'all') next.set('platform', nextPlatform);
    if (nextPubStatus !== 'all' && nextPlatform !== 'x') next.set('pubStatus', nextPubStatus);
    setSearchParams(next);
    setPage(1);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !(document.activeElement instanceof HTMLInputElement) &&
        !(document.activeElement instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const fetchPosts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.listPosts({
        page,
        limit: PAGE_LIMIT,
        status: statusFilter === 'all' ? undefined : statusFilter,
        isDuplicate: onlyDuplicates ? true : false,
        search: debouncedSearch || undefined,
        sort: sortBy,
        platform: platformFilter === 'all' ? undefined : platformFilter,
        publicationStatus:
          platformFilter === 'x' || pubStatusFilter === 'all' ? undefined : pubStatusFilter,
      });
      setPosts(response.items);
      setTotal(response.total);
      setTotalPages(response.totalPages);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách bài viết');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, onlyDuplicates, debouncedSearch, sortBy, platformFilter, pubStatusFilter]);

  useEffect(() => {
    void fetchPosts();
  }, [fetchPosts, refreshNonce]);

  useEffect(() => {
    setSelectedIds([]);
  }, [page, statusFilter, onlyDuplicates, debouncedSearch, sortBy, platformFilter, pubStatusFilter]);

  const selectablePostsOnPage = useMemo(() => posts.filter(isSelectablePost), [posts]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedQueueIds = useMemo(
    () => posts.filter((p) => selectedSet.has(p.id) && isQueuedPost(p)).map((p) => p.id),
    [posts, selectedSet],
  );
  const allSelectableOnPageSelected =
    selectablePostsOnPage.length > 0 && selectablePostsOnPage.every((p) => selectedSet.has(p.id));
  const canShowQueueActions =
    statusFilter === 'all' || statusFilter === 'pending' || statusFilter === 'scheduled';

  const toggleSelectPost = useCallback((postId: string) => {
    setSelectedIds((prev) =>
      prev.includes(postId) ? prev.filter((id) => id !== postId) : [...prev, postId],
    );
  }, []);

  const toggleSelectAllOnPage = () => {
    if (allSelectableOnPageSelected) {
      const pageIds = new Set(selectablePostsOnPage.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const p of selectablePostsOnPage) next.add(p.id);
        return Array.from(next);
      });
    }
  };

  const handleQuickStatus = async (postId: string, nextStatus: 'posted' | 'ignored') => {
    try {
      await apiClient.updatePost(postId, { status: nextStatus });
      showToast(
        nextStatus === 'posted'
          ? 'Đã đánh dấu bài viết là Đã đăng.'
          : 'Đã chuyển bài viết sang trạng thái Bỏ qua.',
        'success',
      );
      await Promise.all([fetchPosts(), refreshCounts()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cập nhật trạng thái thất bại', 'error');
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Đã sao chép nội dung bài viết.', 'success');
    } catch {
      showToast('Không thể sao chép nội dung vào Clipboard.', 'error');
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
          : { ids: selectedQueueIds };

      const result = await apiClient.bulkDeleteQueuePosts(payload);
      setConfirmMode(null);
      setSelectedIds([]);
      showToast(
        result.deletedCount > 0
          ? `Đã xóa ${result.deletedCount} bài viết khỏi hàng đợi.`
          : 'Không có bài viết nào trong hàng đợi để xóa.',
        'success',
      );
      if (page > 1 && (confirmMode === 'all' || selectedIds.length >= posts.length)) {
        setPage(1);
      } else {
        await Promise.all([fetchPosts(), refreshCounts()]);
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Xóa hàng loạt thất bại', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const orderedSelectedPosts = useMemo(
    () => posts.filter((p) => selectedSet.has(p.id)),
    [posts, selectedSet],
  );

  const handleBulkScheduleSubmit = async (payload: {
    post_ids: string[];
    platforms: SocialPlatform[];
    start_date: string;
    time_slots: string[];
    timezone_offset_minutes: number;
  }) => {
    setBulkScheduling(true);
    try {
      const res = await apiClient.bulkSchedulePublications(payload);
      setBulkScheduleOpen(false);
      setSelectedIds([]);
      showToast(
        `Đã xếp lịch ${res.scheduledPostsCount} bài theo khung giờ (${res.timeSlots.join(', ')}).`,
        'success',
      );
      await Promise.all([fetchPosts(), refreshCounts()]);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Xếp lịch hàng loạt thất bại', 'error');
    } finally {
      setBulkScheduling(false);
    }
  };

  const handleConfirmDuplicateDelete = async () => {
    if (!pendingDuplicateDelete) return;
    setDeleting(true);
    try {
      await apiClient.deletePost(pendingDuplicateDelete.id);
      setPendingDuplicateDelete(null);
      showToast('Đã đánh dấu trùng lặp và xóa bài viết.', 'success');
      if (page > 1 && posts.length <= 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        await Promise.all([fetchPosts(), refreshCounts()]);
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Không thể xóa bài viết trùng lặp', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const activeQueueCount =
    statusFilter === 'pending'
      ? counts.pending
      : statusFilter === 'scheduled'
        ? counts.scheduled
        : counts.pending + counts.scheduled;

  const pageHeading = onlyDuplicates
    ? 'Rà soát trùng lặp'
    : statusFilter === 'all'
      ? 'Tất cả bài viết'
      : STATUS_LABELS[statusFilter];

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setFilters('all', false, 'all', 'all');
  };

  const hasPlatformOrPubFilter = platformFilter !== 'all' || pubStatusFilter !== 'all';

  const renderEmptyState = () => {
    if (hasPlatformOrPubFilter) {
      return (
        <EmptyState
          icon={<Globe size={20} />}
          title="Không có bài viết khớp bộ lọc nền tảng"
          description="Thử chọn nền tảng hoặc trạng thái xuất bản khác, hoặc mở một bài viết để duyệt lịch lên Facebook / Threads."
          action={
            <button type="button" className="btn btn-sm" onClick={resetFilters}>
              Đặt lại bộ lọc
            </button>
          }
        />
      );
    }
    if (debouncedSearch) {
      return (
        <EmptyState
          icon={<Search size={20} />}
          title="Không tìm thấy kết quả phù hợp"
          description={`Không có bài viết nào khớp với "${debouncedSearch}".`}
          action={
            <button type="button" className="btn btn-sm" onClick={resetFilters}>
              Xóa từ khóa
            </button>
          }
        />
      );
    }
    if (onlyDuplicates) {
      return (
        <EmptyState
          icon={<CheckCircle2 size={20} />}
          title="Không có bài viết nghi trùng lặp"
          description="Tất cả bài viết hiện tại đều có nội dung khác biệt."
          action={
            <button type="button" className="btn btn-sm" onClick={() => setFilters('all', false)}>
              Xem tất cả bài viết
            </button>
          }
        />
      );
    }
    if (statusFilter === 'pending') {
      return (
        <EmptyState
          icon={<Clock size={20} />}
          title="Không có bài nào đang chờ đăng"
          description="Mọi bài viết mới từ Mezon đều đã được xử lý."
          action={
            <button type="button" className="btn btn-sm" onClick={() => setFilters('all', false)}>
              Xem tất cả bài viết
            </button>
          }
        />
      );
    }
    if (statusFilter === 'scheduled') {
      return (
        <EmptyState
          icon={<AlarmClock size={20} />}
          title="Chưa có bài viết nào đang hẹn giờ"
          description="Mở một bài viết và bật báo thức để bot nhắc bạn trên Mezon đúng giờ."
          action={
            <button type="button" className="btn btn-sm" onClick={() => setFilters('pending', false)}>
              Xem bài chờ đăng
            </button>
          }
        />
      );
    }
    return (
      <EmptyState
        icon={<Inbox size={20} />}
        title="Chưa có bài viết nào"
        description="Tin nhắn mới từ các channel Mezon được kết nối sẽ tự động xuất hiện tại đây."
        action={
          <button type="button" className="btn btn-sm" onClick={triggerRefresh}>
            <RefreshCw size={14} /> Kiểm tra lại
          </button>
        }
      />
    );
  };

  return (
    <div style={{ maxWidth: 1060, margin: '0 auto' }}>
      <header className="calm-header">
        <div className="calm-header-title">
          <h1 className="page-title" style={{ fontSize: 22 }}>
            {pageHeading}
          </h1>
          <span className="count-pill">{total}</span>
        </div>

        <div className="calm-header-controls">
          <div className="search-box" style={{ minWidth: 240, maxWidth: 320 }}>
            <Search size={14} className="search-icon" />
            <input
              ref={searchInputRef}
              type="search"
              className="input search-input"
              placeholder="Tìm bài viết..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Tìm kiếm bài viết"
            />
            {searchInput ? (
              <button
                type="button"
                className="search-clear"
                onClick={() => setSearchInput('')}
                aria-label="Xóa từ khóa tìm kiếm"
              >
                <X size={13} />
              </button>
            ) : (
              <kbd className="search-kbd">/</kbd>
            )}
          </div>

          <div className="sort-control" title="Sắp xếp danh sách bài viết">
            <ArrowUpDown size={14} className="text-muted" aria-hidden="true" />
            <select
              id="posts-sort-select"
              className="select sort-select"
              value={sortBy}
              onChange={(event) => {
                setSortBy(event.target.value as PostSortOption);
                setPage(1);
              }}
              aria-label="Sắp xếp bài viết"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {canShowQueueActions && activeQueueCount > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost-danger"
              onClick={() => setConfirmMode('all')}
              disabled={deleting || loading}
              title="Xóa toàn bộ bài đang ở hàng đợi"
            >
              <Trash2 size={14} />
              Dọn hàng đợi
            </button>
          )}

          <div className="view-switcher" role="group" aria-label="Chế độ hiển thị">
            <button
              type="button"
              className={`view-btn${viewMode === 'list' ? ' active' : ''}`}
              onClick={() => updateViewMode('list')}
              title="Danh sách"
              aria-label="Danh sách"
            >
              <List size={15} />
            </button>
            <button
              type="button"
              className={`view-btn${viewMode === 'grid' ? ' active' : ''}`}
              onClick={() => updateViewMode('grid')}
              title="Lưới"
              aria-label="Lưới"
            >
              <LayoutGrid size={15} />
            </button>
          </div>
        </div>
      </header>

      <div className="dashboard-filter-bar" aria-label="Bộ lọc nền tảng và trạng thái xuất bản">
        <div className="platform-filter-group" role="group" aria-label="Lọc theo nền tảng">
          <span className="filter-bar-label">
            <Filter size={13} /> Nền tảng:
          </span>
          {PLATFORM_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`platform-filter-btn${platformFilter === opt.value ? ' active' : ''}`}
              onClick={() =>
                setFilters(
                  statusFilter,
                  onlyDuplicates,
                  opt.value,
                  opt.value === 'x' ? 'all' : pubStatusFilter,
                )
              }
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="platform-filter-right">
          {platformFilter !== 'x' && (
            <select
              className="select pub-status-filter-select"
              aria-label="Lọc theo trạng thái xuất bản Facebook và Threads"
              value={pubStatusFilter}
              onChange={(e) =>
                setFilters(
                  statusFilter,
                  onlyDuplicates,
                  platformFilter,
                  e.target.value as PubStatusFilter,
                )
              }
            >
              {PUB_STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}

          {hasPlatformOrPubFilter && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setFilters(statusFilter, onlyDuplicates, 'all', 'all')}
            >
              <X size={13} /> Xóa lọc
            </button>
          )}
        </div>
      </div>

      <div className="toolbar-row mobile-only-tabs" style={{ marginBottom: 14 }}>
        <div className="status-tabs" role="tablist" aria-label="Lọc theo trạng thái">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.value}
              className={`tab-btn${statusFilter === tab.value ? ' active' : ''}`}
              onClick={() => setFilters(tab.value, onlyDuplicates)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <EmptyState
          icon={<AlertTriangle size={20} className="text-danger" />}
          title="Không thể tải danh sách bài viết"
          description={error}
          action={
            <button type="button" className="btn btn-sm" onClick={triggerRefresh}>
              <RefreshCw size={14} /> Thử lại
            </button>
          }
        />
      ) : loading && posts.length === 0 ? (
        viewMode === 'grid' ? <PostGridSkeleton /> : <PostListSkeleton />
      ) : !loading && posts.length === 0 ? (
        renderEmptyState()
      ) : viewMode === 'grid' ? (
        <div className="post-grid">
          {posts.map((post) => (
            <PostGridItem
              key={post.id}
              post={post}
              selected={selectedSet.has(post.id)}
              selectable={isSelectablePost(post)}
              onToggleSelect={toggleSelectPost}
              onOpen={(id) => navigate(`/posts/${id}`)}
              onQuickStatus={handleQuickStatus}
              onMarkDuplicateDelete={(p) => setPendingDuplicateDelete(p)}
              onCopyText={handleCopyText}
              onDownloadComplete={(msg) => showToast(msg, 'info')}
            />
          ))}
        </div>
      ) : (
        (() => {
          const queueGroup = posts.filter(isQueuedPost);
          const doneGroup = posts.filter((p) => !isQueuedPost(p));
          const shouldGroup =
            statusFilter === 'all' &&
            !onlyDuplicates &&
            queueGroup.length > 0 &&
            doneGroup.length > 0;

          const renderCard = (post: Post) => (
            <PostListItem
              key={post.id}
              post={post}
              selected={selectedSet.has(post.id)}
              selectable={isSelectablePost(post)}
              onToggleSelect={toggleSelectPost}
              onOpen={(id) => navigate(`/posts/${id}`)}
              onQuickStatus={handleQuickStatus}
              onMarkDuplicateDelete={(p) => setPendingDuplicateDelete(p)}
              onCopyText={handleCopyText}
              onDownloadComplete={(msg) => showToast(msg, 'info')}
            />
          );

          if (!shouldGroup) {
            return <div className="post-list">{posts.map(renderCard)}</div>;
          }

          return (
            <div className="post-groups">
              <section className="post-group">
                <div className="post-group-header">
                  <span className="post-group-dot queue" aria-hidden="true" />
                  <h2 className="post-group-title">Hàng đợi cần đăng</h2>
                  <span className="post-group-count">{queueGroup.length}</span>
                </div>
                <div className="post-list">{queueGroup.map(renderCard)}</div>
              </section>

              <section className="post-group">
                <div className="post-group-header">
                  <span className="post-group-dot done" aria-hidden="true" />
                  <h2 className="post-group-title">Đã xuất bản & Bỏ qua</h2>
                  <span className="post-group-count">{doneGroup.length}</span>
                </div>
                <div className="post-list">{doneGroup.map(renderCard)}</div>
              </section>
            </div>
          );
        })()
      )}

      {totalPages > 1 && (
        <div className="pagination-bar">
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

      <FloatingBulkActions
        selectedCount={selectedIds.length}
        selectedQueueCount={selectedQueueIds.length}
        pageSelectableCount={selectablePostsOnPage.length}
        allPageSelected={allSelectableOnPageSelected}
        showDeleteAllQueue={canShowQueueActions && activeQueueCount > 0}
        deleting={deleting || bulkScheduling}
        onToggleSelectAll={toggleSelectAllOnPage}
        onClear={() => setSelectedIds([])}
        onBulkSchedule={() => setBulkScheduleOpen(true)}
        onDeleteSelected={() => setConfirmMode('selected')}
        onDeleteAllQueue={() => setConfirmMode('all')}
        deleteAllLabel={
          isQueueStatusFilter(statusFilter)
            ? `Xóa tất cả ${STATUS_LABELS[statusFilter]}`
            : 'Xóa toàn bộ hàng đợi'
        }
      />

      <ConfirmDialog
        open={confirmMode !== null}
        title="Xác nhận xóa bài viết trong hàng đợi"
        description={
          confirmMode === 'all'
            ? `Bạn có chắc chắn muốn xóa toàn bộ bài viết đang ở hàng đợi${isQueueStatusFilter(statusFilter) ? ` (${STATUS_LABELS[statusFilter]})` : ''
            }? Hành động này không thể hoàn tác.`
            : `Bạn có chắc chắn muốn xóa ${selectedQueueIds.length} bài viết trong hàng đợi đã chọn? Hành động này không thể hoàn tác.`
        }
        confirmLabel="Xác nhận xóa"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={() => void handleBulkDeleteConfirm()}
        onCancel={() => setConfirmMode(null)}
      />

      <ConfirmDialog
        open={pendingDuplicateDelete !== null}
        title="Đánh dấu trùng lặp & Xóa bài viết?"
        description={
          pendingDuplicateDelete
            ? `Bài viết của ${pendingDuplicateDelete.authorName} sẽ được đánh dấu là trùng lặp và xóa vĩnh viễn khỏi hệ thống.`
            : ''
        }
        confirmLabel="Xác nhận xóa"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={() => void handleConfirmDuplicateDelete()}
        onCancel={() => setPendingDuplicateDelete(null)}
      />

      <BulkScheduleModal
        open={bulkScheduleOpen}
        posts={orderedSelectedPosts}
        submitting={bulkScheduling}
        onClose={() => setBulkScheduleOpen(false)}
        onError={(msg) => showToast(msg, 'error')}
        onSubmit={handleBulkScheduleSubmit}
      />

      <Toast toast={toast} onClose={handleCloseToast} />
    </div>
  );
}
