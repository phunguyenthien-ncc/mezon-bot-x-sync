import { AlarmClock, Send } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';

export function Layout() {
  const location = useLocation();
  const isSubPage = location.pathname !== '/';
  const isSettingsPage = location.pathname.startsWith('/schedule-settings');

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <Send size={20} />
            <span>Mezon → X Sync</span>
          </Link>

          <nav style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Link
              to="/schedule-settings"
              className={`btn ${isSettingsPage ? 'btn-primary' : 'btn-accent'}`}
            >
              <AlarmClock size={16} />
              Nhân sự & Lịch nhắc
            </Link>
            {isSubPage && (
              <Link to="/" className="btn">
                ← Danh sách bài viết
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="container">
        <Outlet />
      </main>
    </div>
  );
}
