import { AlertTriangle } from 'lucide-react';
import type { PostStatus } from '../../types/post';
import { STATUS_LABELS } from '../../utils/format';

export function StatusBadge({ status }: { status: PostStatus }) {
  return (
    <span className={`badge badge-${status}`}>
      <span className="badge-dot" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function DuplicateBadge({ title }: { title?: string }) {
  return (
    <span className="badge badge-duplicate" title={title}>
      <AlertTriangle size={11} />
      Nghi trùng lặp
    </span>
  );
}

const AVATAR_TONES = [
  { bg: 'rgba(99, 102, 241, 0.14)', fg: '#4f46e5' },
  { bg: 'rgba(14, 165, 233, 0.14)', fg: '#0284c7' },
  { bg: 'rgba(16, 185, 129, 0.14)', fg: '#059669' },
  { bg: 'rgba(245, 158, 11, 0.14)', fg: '#b45309' },
  { bg: 'rgba(244, 63, 94, 0.13)', fg: '#be123c' },
  { bg: 'rgba(139, 92, 246, 0.14)', fg: '#6d28d9' },
];

export function AuthorAvatar({ name, size = 32 }: { name: string; size?: number }) {
  const clean = (name || 'User').trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  const tone = AVATAR_TONES[hash % AVATAR_TONES.length];
  const parts = clean.split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();

  return (
    <span
      className="author-avatar"
      style={{
        width: size,
        height: size,
        background: tone.bg,
        color: tone.fg,
        fontSize: Math.max(10, Math.round(size * 0.36)),
      }}
      aria-hidden="true"
    >
      {initials || '?'}
    </span>
  );
}
