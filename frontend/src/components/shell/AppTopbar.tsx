import { ChevronRight, Menu, RefreshCw, Search } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useWorkspace } from '../../context/WorkspaceContext';
import { STATUS_LABELS } from '../../utils/format';
import type { PostStatus } from '../../types/post';

interface AppTopbarProps {
  onOpenMobileMenu: () => void;
}

export function AppTopbar({ onOpenMobileMenu }: AppTopbarProps) {
  const location = useLocation();
  const { setCommandOpen, triggerRefresh } = useWorkspace();

  const isDetail = location.pathname.startsWith('/posts/');
  const isScheduleSettings = location.pathname === '/schedule-settings';
  const isSocialAccounts = location.pathname === '/social-accounts';
  const searchParams = new URLSearchParams(location.search);
  const statusParam = searchParams.get('status') as PostStatus | null;
  const dupParam = searchParams.get('duplicate') === 'true';

  let subCrumb: string | null = null;
  if (isDetail) {
    subCrumb = 'Biên tập & Xem trước';
  } else if (isScheduleSettings) {
    subCrumb = 'Lịch nhắc cố định';
  } else if (isSocialAccounts) {
    subCrumb = 'Tài khoản mạng xã hội';
  } else if (dupParam) {
    subCrumb = 'Rà soát trùng lặp';
  } else if (statusParam && STATUS_LABELS[statusParam]) {
    subCrumb = STATUS_LABELS[statusParam];
  }

  return (
    <header className="app-topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="btn btn-sm btn-ghost btn-icon mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Mở menu điều hướng"
        >
          <Menu size={18} />
        </button>

        <nav className="breadcrumbs" aria-label="Breadcrumb">
          {subCrumb ? (
            <>
              <Link to="/" className="breadcrumb-link">
                Không gian xuất bản
              </Link>
              <ChevronRight size={14} />
              <span className="breadcrumb-current">{subCrumb}</span>
            </>
          ) : (
            <span className="breadcrumb-current">Không gian xuất bản</span>
          )}
        </nav>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="cmd-trigger"
          onClick={() => setCommandOpen(true)}
          aria-label="Mở bảng lệnh nhanh"
        >
          <Search size={14} />
          <span>Tìm nhanh...</span>
          <kbd>Ctrl K</kbd>
        </button>

        <button
          type="button"
          className="btn btn-sm btn-ghost btn-icon"
          onClick={triggerRefresh}
          title="Làm mới dữ liệu"
          aria-label="Làm mới dữ liệu"
        >
          <RefreshCw size={15} />
        </button>
      </div>
    </header>
  );
}
