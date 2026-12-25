import { Eye, Link2, Monitor, Moon, Smartphone, Sun } from 'lucide-react';
import { Fragment, useState } from 'react';
import { buildMediaProxyUrl } from '../../api/client';
import type { PostAttachment } from '../../types/post';
import { isImageAttachment } from '../../utils/imageClipboard';
import { resolveXWebIntentParts } from '../../utils/xWebIntent';

interface LiveXPreviewProps {
  authorName: string;
  text: string;
  includeUrl: boolean;
  customUrl: string;
  includeClanInvite?: boolean;
  clanInviteUrl?: string;
  clanInvitePrefix?: string;
  attachments: PostAttachment[];
}

const TOKEN_REGEX = /(https?:\/\/[^\s]+|#[A-Za-z0-9_\u00C0-\u1EF9]+|@[A-Za-z0-9_]+)/g;

function renderHighlightedText(text: string) {
  if (!text.trim()) {
    return (
      <span style={{ opacity: 0.55, fontStyle: 'italic' }}>
        Nhập nội dung bên trái để xem mô phỏng trực tiếp bài đăng trên X...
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
        <span key={idx} className="x-token">
          {part}
        </span>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function LiveXPreview({
  authorName,
  text,
  includeUrl,
  customUrl,
  includeClanInvite = false,
  clanInviteUrl = '',
  clanInvitePrefix = '',
  attachments,
}: LiveXPreviewProps) {
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');

  const images = attachments.filter(isImageAttachment).slice(0, 4);
  const initials = authorName.trim().slice(0, 2).toUpperCase() || 'MX';
  const { text: displayText, url: standaloneUrl } = resolveXWebIntentParts({
    text,
    includeUrl,
    customUrl,
    includeClanInvite,
    clanInviteUrl,
    clanInvitePrefix,
  });

  let displayHost = '';
  if (standaloneUrl) {
    try {
      displayHost = new URL(standaloneUrl).host;
    } catch {
      displayHost = standaloneUrl;
    }
  }

  return (
    <section className="card">
      <div className="section-header">
        <div>
          <h2 className="section-title">
            <Eye size={15} />
            Xem trước X
          </h2>
          <p className="section-subtitle">Mô phỏng bố cục thực tế trước khi mở X Web Intent.</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div className="view-switcher" role="group" aria-label="Kích thước khung xem trước">
            <button
              type="button"
              className={`view-btn${viewport === 'desktop' ? ' active' : ''}`}
              onClick={() => setViewport('desktop')}
              title="Khung Desktop"
              aria-label="Khung Desktop"
            >
              <Monitor size={14} />
            </button>
            <button
              type="button"
              className={`view-btn${viewport === 'mobile' ? ' active' : ''}`}
              onClick={() => setViewport('mobile')}
              title="Khung Mobile"
              aria-label="Khung Mobile"
            >
              <Smartphone size={14} />
            </button>
          </div>

          <div className="view-switcher" role="group" aria-label="Giao diện X">
            <button
              type="button"
              className={`view-btn${previewTheme === 'light' ? ' active' : ''}`}
              onClick={() => setPreviewTheme('light')}
              title="Nền X Sáng"
              aria-label="Nền X Sáng"
            >
              <Sun size={14} />
            </button>
            <button
              type="button"
              className={`view-btn${previewTheme === 'dark' ? ' active' : ''}`}
              onClick={() => setPreviewTheme('dark')}
              title="Nền X Tối"
              aria-label="Nền X Tối"
            >
              <Moon size={14} />
            </button>
          </div>
        </div>
      </div>

      <div className="preview-frame-shell">
        <div
          className={`x-device-frame${previewTheme === 'dark' ? ' x-dark' : ''}${
            viewport === 'mobile' ? ' mobile-width' : ''
          }`}
        >
          <div className="x-header">
            <span className="x-avatar" aria-hidden="true">
              {initials}
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14, lineHeight: 1.25 }}>{authorName}</div>
              <div style={{ fontSize: 12, opacity: 0.6 }}>Bản nháp từ Mezon</div>
            </div>
          </div>

          <div className="x-text">{renderHighlightedText(displayText)}</div>

          {standaloneUrl && (
            <div className="x-url-card">
              <Link2 size={15} style={{ flexShrink: 0, color: '#1d9bf0' }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 12 }}>{displayHost}</div>
                <div
                  style={{
                    fontSize: 11.5,
                    opacity: 0.7,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {standaloneUrl}
                </div>
              </div>
            </div>
          )}

          {images.length > 0 && (
            <div className={`x-media-grid count-${images.length}`}>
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
        </div>

        <div className="x-sim-banner">
          Bản mô phỏng giao diện X · Ảnh cần được dán thủ công khi đăng qua X Web Intent
        </div>
      </div>
    </section>
  );
}
