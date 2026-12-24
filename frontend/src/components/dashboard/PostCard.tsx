import {
  AlarmClock,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Copy,
  Image as ImageIcon,
  Link2,
  MoreHorizontal,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildMediaProxyUrl } from '../../api/client';
import type { Post } from '../../types/post';
import { formatAlarmSchedule, formatDateTime } from '../../utils/format';
import { isImageAttachment } from '../../utils/imageClipboard';
import { AuthorAvatar, DuplicateBadge, StatusBadge } from '../ui/StatusBadge';

export interface PostCardProps {
  post: Post;
  selected: boolean;
  selectable: boolean;
  onToggleSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onQuickStatus: (id: string, status: 'posted' | 'ignored') => void;
  onCopyText: (text: string) => void;
  onDownloadComplete: (msg: string) => void;
}

function PostActionMenu({
  post,
  onOpen,
  onQuickStatus,
  onCopyText,
}: Pick<PostCardProps, 'post' | 'onOpen' | 'onQuickStatus' | 'onCopyText'>) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const text = (post.finalContent || post.rawContent || '').trim();

  return (
    <div
      ref={wrapRef}
      className="menu-wrap"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="btn btn-sm btn-ghost btn-icon"
        aria-label="Thao tác khác"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <MoreHorizontal size={15} />
      </button>

      {open && (
        <div className="popover-menu" role="menu">
          <button
            type="button"
            className="popover-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onOpen(post.id);
            }}
          >
            <ArrowUpRight size={14} /> Mở trang biên tập
          </button>

          {text && (
            <button
              type="button"
              className="popover-item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onCopyText(text);
              }}
            >
              <Copy size={14} /> Sao chép nội dung
            </button>
          )}

          {post.status !== 'posted' && (
            <button
              type="button"
              className="popover-item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onQuickStatus(post.id, 'posted');
              }}
            >
              <CheckCircle2 size={14} /> Đánh dấu đã đăng
            </button>
          )}

          {post.status !== 'ignored' && (
            <button
              type="button"
              className="popover-item danger"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onQuickStatus(post.id, 'ignored');
              }}
            >
              <Ban size={14} /> Bỏ qua bài viết
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function PostListItem({
  post,
  selected,
  selectable,
  onToggleSelect,
  onOpen,
  onQuickStatus,
  onCopyText,
}: PostCardProps) {
  const attachments = Array.isArray(post.attachments) ? post.attachments : [];
  const images = attachments.filter(isImageAttachment);
  const excerpt = (post.finalContent || post.rawContent || '').trim();
  const hasActiveAlarm = Boolean(post.alarm?.isEnabled);

  return (
    <article
      className={`post-list-item${selected ? ' selected' : ''}`}
      onClick={() => onOpen(post.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(post.id);
        }
      }}
      tabIndex={0}
      role="button"
    >
      <div className="post-item-left">
        {selectable && (
          <input
            type="checkbox"
            aria-label={`Chọn bài viết của ${post.authorName}`}
            checked={selected}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={() => onToggleSelect(post.id)}
            style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
        )}
        <AuthorAvatar name={post.authorName} size={32} />
      </div>

      <div className="post-item-center">
        <div className="post-item-top">
          <span className="post-author-name">{post.authorName}</span>
          <StatusBadge status={post.status} />
          {post.isDuplicate && (
            <DuplicateBadge
              title={
                post.duplicateOf
                  ? `Nghi trùng với bài của ${post.duplicateOf.authorName}`
                  : 'Nội dung trùng khớp với bài đã lưu trước đó'
              }
            />
          )}
          <span className="post-time">· {formatDateTime(post.createdAt)}</span>
        </div>

        <p className="post-excerpt">
          {excerpt || <em className="text-muted">(Bài viết chỉ có tệp đính kèm)</em>}
        </p>

        {(attachments.length > 0 || post.alarm || (post.includeUrl && post.customUrl)) && (
          <div className="post-meta-inline">
            {attachments.length > 0 && (
              <span className="meta-chip">
                <ImageIcon size={13} />
                {attachments.length} tệp đính kèm
              </span>
            )}

            {post.alarm && (
              <span
                className="meta-chip"
                style={{
                  color: hasActiveAlarm ? 'var(--accent)' : undefined,
                  fontWeight: hasActiveAlarm ? 600 : 400,
                }}
              >
                <AlarmClock size={13} />
                {formatAlarmSchedule(post.alarm)}
                {!hasActiveAlarm ? ' (tắt)' : ''}
              </span>
            )}

            {post.includeUrl && post.customUrl && (
              <span className="meta-chip" style={{ color: 'var(--accent)' }}>
                <Link2 size={13} /> Kèm URL
              </span>
            )}
          </div>
        )}
      </div>

      <div className="post-item-right">
        {images.length > 0 && (
          <div className="thumb-stack" aria-hidden="true">
            <img
              src={buildMediaProxyUrl(images[0].url)}
              alt=""
              className="thumb-stack-item"
              loading="lazy"
            />
            {images.length > 1 && <span className="thumb-stack-more">+{images.length - 1}</span>}
          </div>
        )}

        <PostActionMenu
          post={post}
          onOpen={onOpen}
          onQuickStatus={onQuickStatus}
          onCopyText={onCopyText}
        />
      </div>
    </article>
  );
}

export function PostGridItem({
  post,
  selected,
  selectable,
  onToggleSelect,
  onOpen,
  onQuickStatus,
  onCopyText,
}: PostCardProps) {
  const attachments = Array.isArray(post.attachments) ? post.attachments : [];
  const images = attachments.filter(isImageAttachment);
  const excerpt = (post.finalContent || post.rawContent || '').trim();
  const hasActiveAlarm = Boolean(post.alarm?.isEnabled);

  return (
    <article
      className={`post-grid-item${selected ? ' selected' : ''}`}
      onClick={() => onOpen(post.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(post.id);
        }
      }}
      tabIndex={0}
      role="button"
    >
      {images.length > 0 && (
        <div className="grid-card-cover">
          <img src={buildMediaProxyUrl(images[0].url)} alt={images[0].filename} loading="lazy" />
          {images.length > 1 && <span className="grid-cover-count">+{images.length - 1} ảnh</span>}
        </div>
      )}

      <div className="grid-card-body">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            {selectable && (
              <input
                type="checkbox"
                aria-label={`Chọn bài viết của ${post.authorName}`}
                checked={selected}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                onChange={() => onToggleSelect(post.id)}
                style={{ width: 15, height: 15, accentColor: 'var(--accent)', cursor: 'pointer' }}
              />
            )}
            <AuthorAvatar name={post.authorName} size={26} />
            <span className="post-author-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {post.authorName}
            </span>
          </div>

          <PostActionMenu
            post={post}
            onOpen={onOpen}
            onQuickStatus={onQuickStatus}
            onCopyText={onCopyText}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <StatusBadge status={post.status} />
          {post.isDuplicate && <DuplicateBadge />}
        </div>

        <p className="post-excerpt" style={{ WebkitLineClamp: 3 }}>
          {excerpt || <em className="text-muted">(Bài viết chỉ có tệp đính kèm)</em>}
        </p>

        <div className="grid-card-footer">
          <div className="post-meta-inline" style={{ gap: 8 }}>
            <span className="post-time">{formatDateTime(post.createdAt)}</span>
            {post.alarm && (
              <span className="meta-chip" style={{ color: hasActiveAlarm ? 'var(--accent)' : undefined }}>
                <AlarmClock size={12} /> {post.alarm.alarmTime}
              </span>
            )}
          </div>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--accent)' }}>Biên tập →</span>
        </div>
      </div>
    </article>
  );
}
