import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { apiClient } from '../api/client';

export type ThemeMode = 'light' | 'dark';
export type ConnectionState = 'checking' | 'online' | 'offline';

export interface WorkspaceCounts {
  all: number;
  pending: number;
  scheduled: number;
  posted: number;
  ignored: number;
  duplicates: number;
}

interface WorkspaceContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  counts: WorkspaceCounts;
  refreshCounts: () => Promise<void>;
  connection: ConnectionState;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  refreshNonce: number;
  triggerRefresh: () => void;
}

const THEME_KEY = 'mezon-x-sync-theme';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [connection, setConnection] = useState<ConnectionState>('checking');
  const [commandOpen, setCommandOpen] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [counts, setCounts] = useState<WorkspaceCounts>({
    all: 0,
    pending: 0,
    scheduled: 0,
    posted: 0,
    ignored: 0,
    duplicates: 0,
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const refreshCounts = useCallback(async () => {
    try {
      const [allR, pendingR, scheduledR, postedR, ignoredR, dupR] = await Promise.all([
        apiClient.listPosts({ limit: 1, isDuplicate: false }),
        apiClient.listPosts({ limit: 1, status: 'pending', isDuplicate: false }),
        apiClient.listPosts({ limit: 1, status: 'scheduled', isDuplicate: false }),
        apiClient.listPosts({ limit: 1, status: 'posted', isDuplicate: false }),
        apiClient.listPosts({ limit: 1, status: 'ignored', isDuplicate: false }),
        apiClient.listPosts({ limit: 1, isDuplicate: true }),
      ]);
      setCounts({
        all: allR.total,
        pending: pendingR.total,
        scheduled: scheduledR.total,
        posted: postedR.total,
        ignored: ignoredR.total,
        duplicates: dupR.total,
      });
    } catch {
      // Non-blocking count refresh
    }
  }, []);

  const checkHealth = useCallback(async () => {
    try {
      await apiClient.checkHealth();
      setConnection('online');
    } catch {
      setConnection('offline');
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    void refreshCounts();
  }, [checkHealth, refreshCounts]);

  const triggerRefresh = useCallback(() => {
    setRefreshNonce((n) => n + 1);
    void checkHealth();
    void refreshCounts();
  }, [checkHealth, refreshCounts]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      theme,
      toggleTheme,
      counts,
      refreshCounts,
      connection,
      commandOpen,
      setCommandOpen,
      refreshNonce,
      triggerRefresh,
    }),
    [theme, toggleTheme, counts, refreshCounts, connection, commandOpen, refreshNonce, triggerRefresh],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within WorkspaceProvider');
  }
  return ctx;
}
