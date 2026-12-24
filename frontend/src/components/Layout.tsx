import { ArrowLeft, Send } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';

export function Layout() {
  const location = useLocation();
  const isDetailPage = location.pathname.startsWith('/posts/');

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Send size={17} />
            </span>
            <span>Mezon → X Sync</span>
            <span className="brand-sub">Web Intent</span>
          </Link>

          <nav className="topbar-nav">
            {isDetailPage ? (
              <Link to="/" className="btn btn-sm">
                <ArrowLeft size={14} />
                Danh sách bài viết
              </Link>
            ) : (
              <span className="topbar-hint">
                <span className="status-dot-live" aria-hidden="true" />
                Mezon Listener Active
              </span>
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
