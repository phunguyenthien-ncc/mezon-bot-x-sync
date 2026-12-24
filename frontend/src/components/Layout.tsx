import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { WorkspaceProvider } from '../context/WorkspaceContext';
import { AppSidebar } from './shell/AppSidebar';
import { AppTopbar } from './shell/AppTopbar';
import { CommandPalette } from './ui/CommandPalette';

const SIDEBAR_KEY = 'mezon-x-sync-sidebar-collapsed';

function WorkspaceLayoutInner() {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(SIDEBAR_KEY) === 'true';
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(SIDEBAR_KEY, String(next));
      return next;
    });
  };

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  return (
    <div className="workspace-shell">
      <AppSidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onToggleCollapse={toggleCollapse}
        onCloseMobile={() => setMobileOpen(false)}
      />

      {mobileOpen && (
        <div
          className="drawer-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="workspace-main">
        <AppTopbar onOpenMobileMenu={() => setMobileOpen(true)} />
        <main className="workspace-content">
          <Outlet />
        </main>
      </div>

      <CommandPalette />
    </div>
  );
}

export function Layout() {
  return (
    <WorkspaceProvider>
      <WorkspaceLayoutInner />
    </WorkspaceProvider>
  );
}
