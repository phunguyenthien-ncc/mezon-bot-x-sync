import { AlertTriangle } from 'lucide-react';
import { useEffect, useState } from 'react';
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
  { bg: '#f0f9ff', fg: '#0e6bb5' },
  { bg: '#f0fdf4', fg: '#15803d' },
  { bg: '#fff7ed', fg: '#c2410c' },
  { bg: '#f5f3ff', fg: '#6d28d9' },
  { bg: '#ecfeff', fg: '#0e7490' },
  { bg: '#fdf2f8', fg: '#be185d' },
];

export function AuthorAvatar({
  name,
  size = 32,
  avatarUrl,
}: {
  name: string;
  size?: number;
  avatarUrl?: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const clean = (name || 'User').trim();
  const trimmedUrl = avatarUrl?.trim() || '';

  if (trimmedUrl && !imgFailed) {
    return (
      <img
        src={trimmedUrl}
        alt={clean}
        className="author-avatar author-avatar-img"
        style={{ width: size, height: size }}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setImgFailed(true)}
      />
    );
  }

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
