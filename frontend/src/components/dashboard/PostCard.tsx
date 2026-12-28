import {
  AlarmClock,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Copy,
  Image as ImageIcon,
  Link2,
  MoreHorizontal,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Post } from '../../types/post';
import { formatAlarmSchedule, formatDateTime } from '../../utils/format';
import { isImageAttachment } from '../../utils/imageClipboard';
import { countPostCharacters, X_MAX_CHAR_COUNT } from '../../utils/xWebIntent';
import { PlatformBadgesRow } from '../ui/PlatformPublicationBadges';
import { AuthorAvatar, DuplicateBadge } from '../ui/StatusBadge';

export interface PostCardProps {
  post: Post;
  selected: boolean;
  selectable: boolean;
  onToggleSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onQuickStatus: (id: string, status: 'posted' | 'ignored') => void;
  onMarkDuplicateDelete?: (post: Post) => void;
  onCopyText: (text: string) => void;
  onDownloadComplete: (msg: string) => void;
}

function PostActionMenu({
  post,
  onOpen,
  onQuickStatus,
  onMarkDuplicateDelete,
  onCopyText,
}: Pick<PostCardProps, 'post' | 'onOpen' | 'onQuickStatus' | 'onMarkDuplicateDelete' | 'onCopyText'>) {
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

          {onMarkDuplicateDelete && (
            <button
              type="button"
              className="popover-item danger"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onMarkDuplicateDelete(post);
              }}
            >
              <Trash2 size={14} /> Đánh dấu trùng & Xóa
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function SelectCheckbox({
  authorName,
  checked,
  onToggle,
  padding,
  stopPropagation = false,
}: {
  authorName: string;
  checked: boolean;
  onToggle: () => void;
  padding: number;
  stopPropagation?: boolean;
}) {
  return (
    <label
      onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
      onKeyDown={stopPropagation ? (e) => e.stopPropagation() : undefined}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding,
        margin: -padding,
        cursor: 'pointer',
        flexShrink: 0,
      }}
    >
      <input
        type="checkbox"
        aria-label={`Chọn bài viết của ${authorName}`}
        checked={checked}
        onChange={onToggle}
        style={{ width: 20, height: 20, accentColor: 'var(--accent)', cursor: 'pointer', margin: 0 }}
      />
    </label>
  );
}

export function PostListItem({
  post,
  selected,
  selectable,
  onToggleSelect,
  onOpen,
  onQuickStatus,
  onMarkDuplicateDelete,
  onCopyText,
}: PostCardProps) {
  const attachments = Array.isArray(post.attachments) ? post.attachments : [];
  const images = attachments.filter(isImageAttachment);
  const excerpt = (post.finalContent || post.rawContent || '').trim();
  const hasActiveAlarm = Boolean(post.alarm?.isEnabled);
  const charCount = countPostCharacters(excerpt);
  const isOverLimit = charCount > X_MAX_CHAR_COUNT;

  return (
    <article
      className={`post-list-item status-${post.status}${selected ? ' selected' : ''}`}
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
      <div
        className="post-item-left"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <span className="checkbox-slot">
          {selectable && (
            <SelectCheckbox
              authorName={post.authorName}
              checked={selected}
              onToggle={() => onToggleSelect(post.id)}
              padding={8}
            />
          )}
        </span>
      </div>

      <div className="post-item-center">
        <p className="post-headline">
          {excerpt || <em className="text-muted">(Bài viết chỉ có tệp đính kèm)</em>}
        </p>

        <div className="post-meta-inline">
          <PlatformBadgesRow xStatus={post.status} publications={post.publications} />

          {post.isDuplicate && (
            <DuplicateBadge
              title={
                post.duplicateOf
                  ? `Nghi trùng với bài của ${post.duplicateOf.authorName}`
                  : 'Nội dung trùng khớp với bài đã lưu trước đó'
              }
            />
          )}

          <span className="meta-author-chip">
            <AuthorAvatar name={post.authorName} avatarUrl={post.authorAvatarUrl} size={20} />
            <span>{post.authorName}</span>
          </span>

          <span className="post-time">· {formatDateTime(post.createdAt)}</span>

          {excerpt && (
            <span
              className={`meta-chip${isOverLimit ? ' text-danger' : ''}`}
              style={{ fontVariantNumeric: 'tabular-nums', fontWeight: isOverLimit ? 600 : 400 }}
              title={`Độ dài bài viết: ${charCount}/${X_MAX_CHAR_COUNT} ký tự`}
            >
              · {charCount}/{X_MAX_CHAR_COUNT}
            </span>
          )}

          {attachments.length > 0 && (
            <span className="meta-chip">
              <ImageIcon size={12} />
              {attachments.length} ảnh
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
              <AlarmClock size={12} />
              {formatAlarmSchedule(post.alarm)}
              {!hasActiveAlarm ? ' (tắt)' : ''}
            </span>
          )}

          {post.includeUrl && post.customUrl && (
            <span className="meta-chip" style={{ color: 'var(--accent)' }}>
              <Link2 size={12} /> URL
            </span>
          )}
        </div>
      </div>

      <div className="post-item-right">
        {images.length > 0 && (
          <div className="thumb-landscape" aria-hidden="true">
            <img
              src={images[0].url}
              alt=""
              className="thumb-landscape-img"
              loading="lazy"
            />
            {images.length > 1 && <span className="thumb-landscape-more">+{images.length - 1}</span>}
          </div>
        )}

        <div className="post-quick-actions" onClick={(e) => e.stopPropagation()}>
          {excerpt && (
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-icon post-quick-icon"
              onClick={() => onCopyText(excerpt)}
              title="Sao chép nội dung"
              aria-label="Sao chép nội dung"
            >
              <Copy size={14} />
            </button>
          )}

          {post.status !== 'posted' && (
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-icon post-quick-icon post-quick-check"
              onClick={() => onQuickStatus(post.id, 'posted')}
              title="Đánh dấu đã đăng lên X"
              aria-label="Đánh dấu đã đăng lên X"
            >
              <CheckCircle2 size={14} />
            </button>
          )}

          {post.isDuplicate && onMarkDuplicateDelete && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => onMarkDuplicateDelete(post)}
              title="Đánh dấu trùng lặp và xóa bài viết này"
            >
              <Trash2 size={13} />
              <span>Xóa trùng</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm post-open-pill"
            onClick={() => onOpen(post.id)}
          >
            <span>{post.status === 'posted' ? 'Xem' : 'Biên tập'}</span>
            <ArrowUpRight size={13} />
          </button>

          <PostActionMenu
            post={post}
            onOpen={onOpen}
            onQuickStatus={onQuickStatus}
            onMarkDuplicateDelete={onMarkDuplicateDelete}
            onCopyText={onCopyText}
          />
        </div>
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
  onMarkDuplicateDelete,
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
          <img src={images[0].url} alt={images[0].filename} loading="lazy" />
          {images.length > 1 && <span className="grid-cover-count">+{images.length - 1} ảnh</span>}
        </div>
      )}

      <div className="grid-card-body">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            {selectable && (
              <SelectCheckbox
                authorName={post.authorName}
                checked={selected}
                onToggle={() => onToggleSelect(post.id)}
                padding={6}
                stopPropagation
              />
            )}
            <AuthorAvatar name={post.authorName} avatarUrl={post.authorAvatarUrl} size={26} />
            <span className="post-author-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {post.authorName}
            </span>
          </div>

          <PostActionMenu
            post={post}
            onOpen={onOpen}
            onQuickStatus={onQuickStatus}
            onMarkDuplicateDelete={onMarkDuplicateDelete}
            onCopyText={onCopyText}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <PlatformBadgesRow xStatus={post.status} publications={post.publications} compact />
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
