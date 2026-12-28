import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { PostPublication, PostStatus, PublicationStatus, SocialPlatform } from '../../types/post';
import { formatDateTime, STATUS_LABELS } from '../../utils/format';

export const PLATFORM_LABELS: Record<SocialPlatform, string> = {
  facebook: 'Facebook',
  threads: 'Threads',
};

export const PLATFORM_SHORT_LABELS: Record<SocialPlatform, string> = {
  facebook: 'FB',
  threads: 'Threads',
};

export const PUBLICATION_STATUS_LABELS: Record<PublicationStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  publishing: 'Đang đăng',
  published: 'Đã đăng',
  failed: 'Lỗi',
};

function formatShortSchedule(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

export function PublicationStatusBadge({
  publication,
  showPlatform = true,
  compact = false,
}: {
  publication: PostPublication;
  showPlatform?: boolean;
  compact?: boolean;
}) {
  const platformName = PLATFORM_LABELS[publication.platform];
  const shortPlatform = PLATFORM_SHORT_LABELS[publication.platform];
  const statusLabel = PUBLICATION_STATUS_LABELS[publication.status];
  const displayLabel =
    compact && publication.status === 'approved' && publication.scheduledAt
      ? formatShortSchedule(publication.scheduledAt)
      : statusLabel;

  const tooltipParts: string[] = [`${platformName}: ${statusLabel}`];
  if (publication.scheduledAt && (publication.status === 'approved' || publication.status === 'pending')) {
    tooltipParts.push(`Lịch đăng: ${formatDateTime(publication.scheduledAt)}`);
  }
  if (publication.publishedAt && publication.status === 'published') {
    tooltipParts.push(`Đã đăng lúc: ${formatDateTime(publication.publishedAt)}`);
  }
  if (publication.retryCount > 0) {
    tooltipParts.push(`Số lần thử lại: ${publication.retryCount}`);
  }
  if (publication.status === 'failed' && publication.lastError) {
    tooltipParts.push(`Lỗi: ${publication.lastError}`);
  }

  const icon =
    publication.status === 'published' ? (
      <CheckCircle2 size={11} />
    ) : publication.status === 'failed' ? (
      <AlertCircle size={11} />
    ) : publication.status === 'publishing' ? (
      <Loader2 size={11} className="spin" />
    ) : (
      <Clock size={11} />
    );

  return (
    <span
      className={`badge platform-pub-badge platform-${publication.platform} pub-status-${publication.status}`}
      title={tooltipParts.join('\n')}
    >
      {showPlatform && <span className="platform-tag">{shortPlatform}</span>}
      {icon}
      <span>{displayLabel}</span>
    </span>
  );
}

export function PlatformBadgesRow({
  xStatus,
  publications,
  compact = false,
}: {
  xStatus: PostStatus;
  publications?: PostPublication[];
  compact?: boolean;
}) {
  const sortedPubs = Array.isArray(publications)
    ? [...publications].sort((a, b) => a.platform.localeCompare(b.platform))
    : [];

  return (
    <span className={`platform-badges-row${compact ? ' compact' : ''}`}>
      <span
        className={`badge badge-${xStatus} platform-pub-badge platform-x`}
        title={`X (Twitter): ${STATUS_LABELS[xStatus]}`}
      >
        <span className="platform-tag">X</span>
        <span className="badge-dot" aria-hidden="true" />
        <span>{STATUS_LABELS[xStatus]}</span>
      </span>

      {sortedPubs.map((pub) => (
        <PublicationStatusBadge key={pub.id} publication={pub} showPlatform compact={compact} />
      ))}
    </span>
  );
}
