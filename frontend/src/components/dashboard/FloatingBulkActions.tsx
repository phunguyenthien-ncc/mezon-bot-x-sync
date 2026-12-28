import { CalendarClock, CheckSquare, Trash2, X } from 'lucide-react';

interface FloatingBulkActionsProps {
  selectedCount: number;
  selectedQueueCount: number;
  pageSelectableCount: number;
  allPageSelected: boolean;
  showDeleteAllQueue: boolean;
  deleting: boolean;
  onToggleSelectAll: () => void;
  onClear: () => void;
  onBulkSchedule: () => void;
  onDeleteSelected: () => void;
  onDeleteAllQueue: () => void;
  deleteAllLabel: string;
}

export function FloatingBulkActions({
  selectedCount,
  selectedQueueCount,
  pageSelectableCount,
  allPageSelected,
  showDeleteAllQueue,
  deleting,
  onToggleSelectAll,
  onClear,
  onBulkSchedule,
  onDeleteSelected,
  onDeleteAllQueue,
  deleteAllLabel,
}: FloatingBulkActionsProps) {
  if (selectedCount === 0) return null;

  return (
    <div className="floating-dock" role="region" aria-label="Thao tác hàng loạt">
      <span className="dock-count">Đã chọn {selectedCount} bài</span>
      <span className="dock-divider" aria-hidden="true" />

      {pageSelectableCount > 0 && (
        <button
          type="button"
          className="btn btn-sm"
          onClick={onToggleSelectAll}
          disabled={deleting}
        >
          <CheckSquare size={14} />
          {allPageSelected ? 'Bỏ chọn trang này' : `Chọn cả trang (${pageSelectableCount})`}
        </button>
      )}

      <button
        type="button"
        className="btn btn-sm btn-accent"
        onClick={onBulkSchedule}
        disabled={deleting}
      >
        <CalendarClock size={14} />
        Duyệt & Hẹn giờ FB / Threads
      </button>

      {selectedQueueCount > 0 && (
        <button
          type="button"
          className="btn btn-sm btn-danger"
          onClick={onDeleteSelected}
          disabled={deleting}
        >
          <Trash2 size={14} />
          Xóa đã chọn ({selectedQueueCount})
        </button>
      )}

      {showDeleteAllQueue && (
        <button
          type="button"
          className="btn btn-sm btn-danger"
          onClick={onDeleteAllQueue}
          disabled={deleting}
        >
          {deleteAllLabel}
        </button>
      )}

      <button
        type="button"
        className="btn btn-sm btn-ghost btn-icon"
        style={{ color: 'inherit' }}
        onClick={onClear}
        disabled={deleting}
        aria-label="Hủy chọn"
        title="Hủy chọn"
      >
        <X size={15} />
      </button>
    </div>
  );
}
