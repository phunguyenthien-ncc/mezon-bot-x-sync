import {
  AlarmClock,
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  Globe,
  Layers,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Sun,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useWorkspace } from '../../context/WorkspaceContext';

interface AppSidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export function AppSidebar({
  collapsed,
  mobileOpen,
  onToggleCollapse,
  onCloseMobile,
}: AppSidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { counts, connection, theme, toggleTheme } = useWorkspace();

  const searchParams = new URLSearchParams(location.search);
  const currentStatus = searchParams.get('status');
  const currentDuplicate = searchParams.get('duplicate') === 'true';
  const isDashboard = location.pathname === '/';
  const isScheduleSettings = location.pathname === '/schedule-settings';
  const isSocialAccounts = location.pathname === '/social-accounts';

  const go = (to: string) => {
    navigate(to);
    onCloseMobile();
  };

  const navItems = [
    {
      id: 'all',
      label: 'Tất cả bài viết',
      count: counts.all,
      icon: <Layers size={16} />,
      active: isDashboard && !currentStatus && !currentDuplicate,
      to: '/',
    },
    {
      id: 'pending',
      label: 'Chờ đăng',
      count: counts.pending,
      icon: <Clock size={16} />,
      active: isDashboard && currentStatus === 'pending' && !currentDuplicate,
      to: '/?status=pending',
    },
    {
      id: 'scheduled',
      label: 'Đã hẹn giờ',
      count: counts.scheduled,
      icon: <AlarmClock size={16} />,
      active: isDashboard && currentStatus === 'scheduled' && !currentDuplicate,
      to: '/?status=scheduled',
    },
    {
      id: 'posted',
      label: 'Đã đăng lên X',
      count: counts.posted,
      icon: <CheckCircle2 size={16} />,
      active: isDashboard && currentStatus === 'posted' && !currentDuplicate,
      to: '/?status=posted',
    },
    {
      id: 'ignored',
      label: 'Bỏ qua',
      count: counts.ignored,
      icon: <Ban size={16} />,
      active: isDashboard && currentStatus === 'ignored' && !currentDuplicate,
      to: '/?status=ignored',
    },
  ];

  const connectionLabel =
    connection === 'online'
      ? 'Mezon đang kết nối'
      : connection === 'offline'
        ? 'Mất kết nối API'
        : 'Đang kiểm tra...';

  return (
    <aside
      className={`app-sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`}
      aria-label="Điều hướng không gian làm việc"
    >
      <div className="sidebar-brand">
        <span className="brand-mark" aria-hidden="true">
          <Send size={15} />
        </span>
        {!collapsed && (
          <div className="brand-text-wrap">
            <span className="brand-name">Mezon → X Sync</span>
            <span className="brand-sub">Publishing Studio</span>
          </div>
        )}
      </div>

      <div className="sidebar-body">
        <div>
          <div className="sidebar-group-label">Không gian xuất bản</div>
          <nav className="sidebar-nav">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`sidebar-item${item.active ? ' active' : ''}`}
                onClick={() => go(item.to)}
                title={collapsed ? `${item.label} (${item.count})` : undefined}
                aria-current={item.active ? 'page' : undefined}
              >
                {item.icon}
                {!collapsed && (
                  <>
                    <span className="sidebar-item-label">{item.label}</span>
                    <span className="sidebar-count">{item.count}</span>
                  </>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div>
          <div className="sidebar-group-label">Kiểm duyệt & Cấu hình</div>
          <nav className="sidebar-nav">
            <button
              type="button"
              className={`sidebar-item${isDashboard && currentDuplicate ? ' active' : ''}`}
              onClick={() => go('/?duplicate=true')}
              title={collapsed ? `Rà soát trùng lặp (${counts.duplicates})` : undefined}
              aria-current={isDashboard && currentDuplicate ? 'page' : undefined}
            >
              <AlertTriangle size={16} />
              {!collapsed && (
                <>
                  <span className="sidebar-item-label">Rà soát trùng lặp</span>
                  <span className="sidebar-count">{counts.duplicates}</span>
                </>
              )}
            </button>

            <button
              type="button"
              className={`sidebar-item${isScheduleSettings ? ' active' : ''}`}
              onClick={() => go('/schedule-settings')}
              title={collapsed ? 'Lịch nhắc cố định' : undefined}
              aria-current={isScheduleSettings ? 'page' : undefined}
            >
              <CalendarClock size={16} />
              {!collapsed && (
                <span className="sidebar-item-label">Lịch nhắc cố định</span>
              )}
            </button>

            <button
              type="button"
              className={`sidebar-item${isSocialAccounts ? ' active' : ''}`}
              onClick={() => go('/social-accounts')}
              title={collapsed ? 'Tài khoản mạng xã hội' : undefined}
              aria-current={isSocialAccounts ? 'page' : undefined}
            >
              <Globe size={16} />
              {!collapsed && (
                <span className="sidebar-item-label">Tài khoản MXH</span>
              )}
            </button>
          </nav>
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="conn-pill" title={connectionLabel}>
          <span className={`conn-dot ${connection}`} aria-hidden="true" />
          {!collapsed && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{connectionLabel}</span>}
        </div>

        <div className="sidebar-footer-actions">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ flex: collapsed ? undefined : 1, justifyContent: collapsed ? 'center' : 'flex-start' }}
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            aria-label={theme === 'dark' ? 'Bật giao diện Sáng' : 'Bật giao diện Tối'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            {!collapsed && <span>{theme === 'dark' ? 'Chế độ Sáng' : 'Chế độ Tối'}</span>}
          </button>

          <button
            type="button"
            className="btn btn-sm btn-ghost btn-icon"
            onClick={onToggleCollapse}
            title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
      </div>
    </aside>
  );
}
