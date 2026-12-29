import { Eye, Globe, Link2, Monitor, Moon, Smartphone, Sun } from 'lucide-react';
import { Fragment, useState } from 'react';
import type { PostAttachment } from '../../types/post';
import { isImageAttachment } from '../../utils/imageClipboard';
import { formatClanInviteLine, resolveXWebIntentParts } from '../../utils/xWebIntent';

type PreviewPlatform = 'x' | 'threads' | 'facebook';

const THREADS_MAX_CHARS = 500;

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

function renderHighlightedText(text: string, placeholder: string) {
  if (!text.trim()) {
    return <span style={{ opacity: 0.55, fontStyle: 'italic' }}>{placeholder}</span>;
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

function buildCombinedMultiPlatformText(params: {
  text: string;
  includeUrl: boolean;
  customUrl: string;
  includeClanInvite: boolean;
  clanInviteUrl: string;
  clanInvitePrefix: string;
}): string {
  let out = (params.text ?? '').trim();

  if (params.includeClanInvite) {
    const clanLine = formatClanInviteLine(params.clanInviteUrl, params.clanInvitePrefix);
    const clanUrl = params.clanInviteUrl.trim();
    if (clanLine && (!clanUrl || !out.includes(clanUrl))) {
      out = out ? `${out}\n\n${clanLine}` : clanLine;
    }
  }

  const url = params.includeUrl ? params.customUrl.trim() : '';
  if (url && !out.includes(url)) {
    out = out ? `${out}\n\n${url}` : url;
  }

  return out;
}

function truncateUnicode(text: string, maxChars: number): { text: string; truncated: boolean } {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return { text, truncated: false };
  const slice = chars.slice(0, maxChars - 1).join('');
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace > maxChars * 0.6 ? slice.slice(0, lastSpace) : slice;
  return { text: `${trimmed.trimEnd()}…`, truncated: true };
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
  const [platform, setPlatform] = useState<PreviewPlatform>('x');
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');

  const allImages = attachments.filter(isImageAttachment);
  const xImages = allImages.slice(0, 4);
  const threadsImages = allImages.slice(0, 20);
  const fbImages = allImages.slice(0, 4);
  const fbExtraImages = Math.max(0, allImages.length - 4);

  const initials = authorName.trim().slice(0, 2).toUpperCase() || 'MX';
  const { text: xDisplayText, url: xStandaloneUrl } = resolveXWebIntentParts({
    text,
    includeUrl,
    customUrl,
    includeClanInvite,
    clanInviteUrl,
    clanInvitePrefix,
  });

  const combinedText = buildCombinedMultiPlatformText({
    text,
    includeUrl,
    customUrl,
    includeClanInvite,
    clanInviteUrl,
    clanInvitePrefix,
  });
  const threadsFormatted = truncateUnicode(combinedText, THREADS_MAX_CHARS);

  let displayHost = '';
  if (xStandaloneUrl) {
    try {
      displayHost = new URL(xStandaloneUrl).host;
    } catch {
      displayHost = xStandaloneUrl;
    }
  }

  return (
    <section className="card">
      <div className="section-header">
        <div>
          <h2 className="section-title">
            <Eye size={15} />
            Xem trước đa nền tảng
          </h2>
          <p className="section-subtitle">
            Mô phỏng hiển thị thực tế trước khi xuất bản lên X, Threads hoặc Facebook Page.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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

          <div className="view-switcher" role="group" aria-label="Giao diện xem trước">
            <button
              type="button"
              className={`view-btn${previewTheme === 'light' ? ' active' : ''}`}
              onClick={() => setPreviewTheme('light')}
              title="Nền Sáng"
              aria-label="Nền Sáng"
            >
              <Sun size={14} />
            </button>
            <button
              type="button"
              className={`view-btn${previewTheme === 'dark' ? ' active' : ''}`}
              onClick={() => setPreviewTheme('dark')}
              title="Nền Tối"
              aria-label="Nền Tối"
            >
              <Moon size={14} />
            </button>
          </div>
        </div>
      </div>

      <div className="preview-platform-tabs" role="tablist" aria-label="Chọn nền tảng xem trước">
        {(
          [
            { id: 'x', label: 'X (Twitter)' },
            { id: 'threads', label: 'Threads' },
            { id: 'facebook', label: 'Facebook Page' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={platform === tab.id}
            className={`tab-btn${platform === tab.id ? ' active' : ''}`}
            onClick={() => setPlatform(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="preview-frame-shell">
        <div
          className={`x-device-frame preview-${platform}${previewTheme === 'dark' ? ' x-dark' : ''}${
            viewport === 'mobile' ? ' mobile-width' : ''
          }`}
        >
          {platform === 'x' && (
            <>
              <div className="x-header">
                <span className="x-avatar" aria-hidden="true">
                  {initials}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, lineHeight: 1.25 }}>{authorName}</div>
                  <div style={{ fontSize: 12, opacity: 0.6 }}>Bản nháp từ Mezon · X</div>
                </div>
              </div>

              <div className="x-text">
                {renderHighlightedText(
                  xDisplayText,
                  'Nhập nội dung để xem mô phỏng trực tiếp bài đăng trên X...',
                )}
              </div>

              {xStandaloneUrl && (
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
                      {xStandaloneUrl}
                    </div>
                  </div>
                </div>
              )}

              {xImages.length > 0 && (
                <div className={`x-media-grid count-${xImages.length}`}>
                  {xImages.map((img, idx) => (
                    <img key={`${img.url}-${idx}`} src={img.url} alt={img.filename} loading="lazy" />
                  ))}
                </div>
              )}
            </>
          )}

          {platform === 'threads' && (
            <>
              <div className="x-header">
                <span className="x-avatar threads-avatar" aria-hidden="true">
                  {initials}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <strong style={{ fontSize: 14 }}>{authorName}</strong>
                    <span style={{ fontSize: 12, opacity: 0.55 }}>Vừa xong</span>
                  </div>
                  <div style={{ fontSize: 12, opacity: 0.6 }}>Threads · Giới hạn 500 ký tự</div>
                </div>
              </div>

              <div className="x-text">
                {renderHighlightedText(
                  threadsFormatted.text,
                  'Nhập nội dung để xem mô phỏng bài đăng trên Threads...',
                )}
              </div>

              {threadsFormatted.truncated && (
                <div className="preview-truncate-note">
                  Nội dung vượt 500 ký tự — ThreadsPublisher sẽ tự cắt gọn đúng như bản xem trước trên.
                </div>
              )}

              {threadsImages.length === 1 && (
                <div className="x-media-grid count-1">
                  <img
                    src={threadsImages[0].url}
                    alt={threadsImages[0].filename}
                    loading="lazy"
                  />
                </div>
              )}

              {threadsImages.length >= 2 && (
                <div className="threads-carousel-strip" aria-label="Xem trước Carousel Threads">
                  {threadsImages.map((img, idx) => (
                    <div key={`${img.url}-${idx}`} className="threads-carousel-slide">
                      <img src={img.url} alt={img.filename} loading="lazy" />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {platform === 'facebook' && (
            <>
              <div className="x-header">
                <span className="x-avatar fb-avatar" aria-hidden="true">
                  {initials}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, lineHeight: 1.25 }}>{authorName}</div>
                  <div
                    style={{
                      fontSize: 12,
                      opacity: 0.65,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>Vừa xong ·</span>
                    <Globe size={11} />
                    <span>Công khai</span>
                  </div>
                </div>
              </div>

              <div className="x-text">
                {renderHighlightedText(
                  combinedText,
                  'Nhập nội dung để xem mô phỏng bài đăng trên Facebook Page...',
                )}
              </div>

              {fbImages.length > 0 && (
                <div className={`x-media-grid count-${fbImages.length}`}>
                  {fbImages.map((img, idx) => (
                    <div key={`${img.url}-${idx}`} className="fb-media-cell">
                      <img src={img.url} alt={img.filename} loading="lazy" />
                      {idx === 3 && fbExtraImages > 0 && (
                        <span className="fb-media-more">+{fbExtraImages}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="x-sim-banner">
          {platform === 'x' &&
            'Bản mô phỏng X · Hỗ trợ tối đa 280 ký tự và 4 ảnh (dán qua Extension hoặc thủ công)'}
          {platform === 'threads' &&
            `Bản mô phỏng Threads · Đăng tự động qua API (tối đa 500 ký tự, Carousel ${threadsImages.length}/20 ảnh)`}
          {platform === 'facebook' &&
            `Bản mô phỏng Facebook Page · Đăng tự động qua Graph API (${allImages.length} ảnh đính kèm)`}
        </div>
      </div>
    </section>
  );
}
