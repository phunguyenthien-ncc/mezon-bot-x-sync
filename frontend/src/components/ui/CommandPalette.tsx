import {
  AlarmClock,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  LayoutDashboard,
  Moon,
  RefreshCw,
  Search,
  Sun,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { Post } from '../../types/post';

interface CommandAction {
  id: string;
  label: string;
  hint?: string;
  icon: JSX.Element;
  run: () => void;
}

export function CommandPalette() {
  const navigate = useNavigate();
  const { commandOpen, setCommandOpen, theme, toggleTheme, triggerRefresh } = useWorkspace();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [matchedPosts, setMatchedPosts] = useState<Post[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!commandOpen) {
      setQuery('');
      setMatchedPosts([]);
      setActiveIndex(0);
      return;
    }
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [commandOpen]);

  useEffect(() => {
    if (!commandOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setMatchedPosts([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      apiClient
        .listPosts({ search: trimmed, limit: 5 })
        .then((res) => {
          if (!cancelled) setMatchedPosts(res.items);
        })
        .catch(() => {
          if (!cancelled) setMatchedPosts([]);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [commandOpen, query]);

  const staticCommands = useMemo<CommandAction[]>(
    () => [
      {
        id: 'go-dashboard',
        label: 'Đi tới Không gian xuất bản (Tất cả bài viết)',
        hint: 'Điều hướng',
        icon: <LayoutDashboard size={15} />,
        run: () => navigate('/'),
      },
      {
        id: 'filter-pending',
        label: 'Lọc bài viết Chờ đăng',
        hint: 'Trạng thái',
        icon: <Clock size={15} />,
        run: () => navigate('/?status=pending'),
      },
      {
        id: 'filter-scheduled',
        label: 'Lọc bài viết Đã hẹn giờ',
        hint: 'Trạng thái',
        icon: <AlarmClock size={15} />,
        run: () => navigate('/?status=scheduled'),
      },
      {
        id: 'filter-posted',
        label: 'Lọc bài viết Đã đăng lên X',
        hint: 'Trạng thái',
        icon: <CheckCircle2 size={15} />,
        run: () => navigate('/?status=posted'),
      },
      {
        id: 'filter-duplicates',
        label: 'Kiểm tra bài nghi trùng lặp',
        hint: 'Rà soát',
        icon: <AlertTriangle size={15} />,
        run: () => navigate('/?duplicate=true'),
      },
      {
        id: 'go-schedule-settings',
        label: 'Cấu hình Lịch nhắc cố định & Danh bạ Mezon',
        hint: 'Cấu hình',
        icon: <CalendarClock size={15} />,
        run: () => navigate('/schedule-settings'),
      },
      {
        id: 'go-social-accounts',
        label: 'Quản lý Tài khoản Mạng xã hội (Facebook & Threads)',
        hint: 'Cấu hình',
        icon: <Globe size={15} />,
        run: () => navigate('/social-accounts'),
      },
      {
        id: 'filter-facebook',
        label: 'Lọc bài viết có lịch Facebook Page',
        hint: 'Nền tảng',
        icon: <Globe size={15} />,
        run: () => navigate('/?platform=facebook'),
      },
      {
        id: 'filter-threads',
        label: 'Lọc bài viết có lịch Threads',
        hint: 'Nền tảng',
        icon: <Globe size={15} />,
        run: () => navigate('/?platform=threads'),
      },
      {
        id: 'refresh',
        label: 'Làm mới dữ liệu hiện tại',
        hint: 'Hành động',
        icon: <RefreshCw size={15} />,
        run: () => triggerRefresh(),
      },
      {
        id: 'toggle-theme',
        label:
          theme === 'dark' ? 'Chuyển sang giao diện Sáng (Aurora)' : 'Chuyển sang giao diện Tối (Midnight)',
        hint: 'Giao diện',
        icon: theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />,
        run: () => toggleTheme(),
      },
    ],
    [navigate, theme, toggleTheme, triggerRefresh],
  );

  const items = useMemo<CommandAction[]>(() => {
    const q = query.trim().toLowerCase();
    const filteredStatic = q
      ? staticCommands.filter((cmd) => cmd.label.toLowerCase().includes(q))
      : staticCommands;

    const postCommands: CommandAction[] = matchedPosts.map((post) => ({
      id: `post-${post.id}`,
      label: `${post.authorName}: ${(post.finalContent || post.rawContent || '(Tệp đính kèm)').slice(0, 68)}`,
      hint: 'Mở bài viết',
      icon: <FileText size={15} />,
      run: () => navigate(`/posts/${post.id}`),
    }));

    return [...postCommands, ...filteredStatic];
  }, [matchedPosts, navigate, query, staticCommands]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length, query]);

  useEffect(() => {
    if (!commandOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setCommandOpen(false);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
      } else if (event.key === 'Enter' && items[activeIndex]) {
        event.preventDefault();
        items[activeIndex].run();
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, commandOpen, items, setCommandOpen]);

  if (!commandOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Bảng lệnh nhanh"
      onClick={() => setCommandOpen(false)}
    >
      <div className="cmd-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cmd-input-row">
          <Search size={16} className="text-muted" />
          <input
            ref={inputRef}
            className="cmd-input"
            placeholder="Tìm bài viết hoặc chọn lệnh nhanh..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Tìm kiếm lệnh hoặc bài viết"
          />
          <kbd>Esc</kbd>
        </div>

        <div className="cmd-list" role="listbox">
          {items.length === 0 ? (
            <div style={{ padding: '20px 12px', textAlign: 'center', fontSize: 13 }} className="text-muted">
              Không tìm thấy lệnh hoặc bài viết phù hợp.
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`cmd-item${idx === activeIndex ? ' active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  item.run();
                  setCommandOpen(false);
                }}
              >
                <span className="cmd-item-left">
                  {item.icon}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.label}
                  </span>
                </span>
                {item.hint && <span style={{ fontSize: 11.5 }} className="text-muted">{item.hint}</span>}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
