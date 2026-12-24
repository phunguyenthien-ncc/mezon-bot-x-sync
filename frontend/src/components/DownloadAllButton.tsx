import { Download, Loader2 } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import type { PostAttachment } from '../types/post';
import { downloadAllAttachments, type DownloadAllResult } from '../utils/download';

interface DownloadAllButtonProps {
  attachments: PostAttachment[];
  compact?: boolean;
  iconOnly?: boolean;
  stopPropagation?: boolean;
  onComplete?: (result: DownloadAllResult) => void;
}

export function DownloadAllButton({
  attachments,
  compact = false,
  iconOnly = false,
  stopPropagation = false,
  onComplete,
}: DownloadAllButtonProps) {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  if (attachments.length < 2) {
    return null;
  }

  const handleClick = async (event: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      event.stopPropagation();
    }
    if (downloading) return;

    setDownloading(true);
    setProgress({ done: 0, total: attachments.length });
    try {
      const result = await downloadAllAttachments(attachments, (done, total) => {
        setProgress({ done, total });
      });
      onComplete?.(result);
    } finally {
      setDownloading(false);
      setProgress(null);
    }
  };

  return (
    <button
      type="button"
      className={`btn${iconOnly ? ' btn-icon-xs' : ''}`}
      style={
        iconOnly
          ? undefined
          : compact
            ? { padding: '4px 10px', fontSize: 12 }
            : undefined
      }
      onClick={(event) => void handleClick(event)}
      disabled={downloading}
      aria-label={`Tải nhanh toàn bộ ${attachments.length} tệp đính kèm`}
      title={`Tải nhanh toàn bộ ${attachments.length} tệp đính kèm`}
    >
      {downloading ? (
        <>
          <Loader2 size={iconOnly || compact ? 13 : 15} className="spin" />
          {!iconOnly && (
            <span>
              Đang tải {progress?.done ?? 0}/{progress?.total ?? attachments.length}...
            </span>
          )}
        </>
      ) : (
        <>
          <Download size={iconOnly || compact ? 13 : 15} />
          {!iconOnly && <span>Tải tất cả ({attachments.length})</span>}
        </>
      )}
    </button>
  );
}
