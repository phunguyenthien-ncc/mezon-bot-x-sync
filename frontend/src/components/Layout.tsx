import { Send } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';

export function Layout() {
  const location = useLocation();
  const isDetailPage = location.pathname.startsWith('/posts/');

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <Send size={20} />
            <span>Mezon → X Sync</span>
          </Link>

          <nav style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isDetailPage ? (
              <Link to="/" className="btn">
                ← Danh sách bài viết
              </Link>
            ) : (
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Dashboard quản lý đăng X (Web Intent)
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
