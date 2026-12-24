import { ArrowLeft, Moon, Send, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';

type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'mezon-x-sync-theme';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function Layout() {
  const location = useLocation();
  const isDetailPage = location.pathname.startsWith('/posts/');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Send size={17} />
            </span>
            <span>Mezon → X Sync</span>
            <span className="brand-sub">Studio</span>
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

            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              aria-label={theme === 'dark' ? 'Bật giao diện Sáng' : 'Bật giao diện Tối'}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </nav>
        </div>
      </header>

      <main className="container">
        <Outlet />
      </main>
    </div>
  );
}
