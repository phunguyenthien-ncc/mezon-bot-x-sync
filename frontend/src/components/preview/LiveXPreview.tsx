import { Eye, Heart, Link2, MessageCircle, Repeat2, Share } from 'lucide-react';
import { Fragment } from 'react';
import { buildMediaProxyUrl } from '../../api/client';
import type { PostAttachment } from '../../types/post';
import { isImageAttachment } from '../../utils/imageClipboard';

interface LiveXPreviewProps {
  authorName: string;
  text: string;
  includeUrl: boolean;
  customUrl: string;
  attachments: PostAttachment[];
}

const TOKEN_REGEX = /(https?:\/\/[^\s]+|#[A-Za-z0-9_\u00C0-\u1EF9]+|@[A-Za-z0-9_]+)/g;

function renderHighlightedText(text: string) {
  if (!text.trim()) {
    return (
      <span className="text-muted" style={{ fontStyle: 'italic' }}>
        Nội dung bài đăng sẽ hiển thị trực tiếp tại đây khi bạn nhập...
      </span>
    );
  }

  const parts = text.split(TOKEN_REGEX);
  return parts.map((part, idx) => {
    if (
      part.startsWith('http://') ||
      part.startsWith('https://') ||
      part.startsWith('#') ||
      part.startsWith('@')
    ) {
      return (
        <span key={idx} className="x-token-highlight">
          {part}
        </span>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function toHandle(name: string): string {
  const clean = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '');
  return `@${clean || 'mezon_user'}`;
}

export function LiveXPreview({
  authorName,
  text,
  includeUrl,
  customUrl,
  attachments,
}: LiveXPreviewProps) {
  const images = attachments.filter(isImageAttachment).slice(0, 4);
  const initials = authorName.trim().slice(0, 2).toUpperCase() || 'MX';
  const trimmedUrl = customUrl.trim();

  let displayHost = '';
  if (includeUrl && trimmedUrl) {
    try {
      displayHost = new URL(trimmedUrl).host;
    } catch {
      displayHost = trimmedUrl;
    }
  }

  return (
    <section className="card">
      <div className="section-header">
        <div>
          <h2 className="section-title">
            <Eye size={16} />
            Xem trước bài đăng trên X (Realtime)
          </h2>
          <p className="section-subtitle">
            Mô phỏng hiển thị thực tế khi bài viết xuất hiện trên dòng thời gian X.
          </p>
        </div>
      </div>

      <div className="x-preview-shell">
        <div className="x-preview-header">
          <span className="x-preview-avatar" aria-hidden="true">
            {initials}
          </span>
          <div>
            <div className="x-preview-name">{authorName}</div>
            <div className="x-preview-handle">{toHandle(authorName)} · Vừa xong</div>
          </div>
        </div>

        <div className="x-preview-text">{renderHighlightedText(text)}</div>

        {includeUrl && trimmedUrl && (
          <div className="x-preview-url-card">
            <Link2 size={16} style={{ flexShrink: 0, color: 'var(--x-link)' }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--text)' }}>
                {displayHost}
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--text-muted)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {trimmedUrl}
              </div>
            </div>
          </div>
        )}

        {images.length > 0 && (
          <div className={`x-preview-media count-${images.length}`}>
            {images.map((img, idx) => (
              <img
                key={`${img.url}-${idx}`}
                src={buildMediaProxyUrl(img.url)}
                alt={img.filename}
                loading="lazy"
              />
            ))}
          </div>
        )}

        <div className="x-preview-actions" aria-hidden="true">
          <span className="meta-chip">
            <MessageCircle size={14} /> 0
          </span>
          <span className="meta-chip">
            <Repeat2 size={14} /> 0
          </span>
          <span className="meta-chip">
            <Heart size={14} /> 0
          </span>
          <span className="meta-chip">
            <Share size={14} />
          </span>
        </div>
      </div>
    </section>
  );
}
