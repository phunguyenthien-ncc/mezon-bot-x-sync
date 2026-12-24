import { AlertTriangle, ArrowUpRight, Columns2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PostDuplicateRef } from '../../types/post';
import { formatDateTime } from '../../utils/format';

interface DuplicateReviewPanelProps {
  currentContent: string;
  duplicateOf: PostDuplicateRef | null | undefined;
}

export function DuplicateReviewPanel({ currentContent, duplicateOf }: DuplicateReviewPanelProps) {
  const [showCompare, setShowCompare] = useState(false);

  return (
    <section className="dup-panel" role="alert" aria-label="Cảnh báo nghi trùng lặp nội dung">
      <div className="dup-panel-header">
        <div>
          <div className="dup-panel-title">
            <AlertTriangle size={16} />
            Phát hiện nội dung nghi trùng lặp (SHA-256)
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Nội dung chuẩn hóa của bài viết này trùng khớp với một bài đã thu thập trước đó
            {duplicateOf ? (
              <>
                {' '}
                của <strong>{duplicateOf.authorName}</strong> ({formatDateTime(duplicateOf.createdAt)})
              </>
            ) : null}
            . Hãy rà soát trước khi xuất bản để tránh đăng lặp lên X.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {duplicateOf?.rawContent && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowCompare((prev) => !prev)}
            >
              <Columns2 size={13} />
              {showCompare ? 'Ẩn so sánh' : 'So sánh nội dung'}
            </button>
          )}
          {duplicateOf && (
            <Link to={`/posts/${duplicateOf.id}`} className="btn btn-sm">
              Xem bài gốc <ArrowUpRight size={13} />
            </Link>
          )}
        </div>
      </div>

      {showCompare && duplicateOf?.rawContent && (
        <div className="compare-grid" style={{ marginTop: 12 }}>
          <div>
            <div className="compare-label">
              Bài gốc · {duplicateOf.authorName} ({formatDateTime(duplicateOf.createdAt)})
            </div>
            <div className="compare-pane" style={{ background: 'var(--surface)' }}>
              {duplicateOf.rawContent}
            </div>
          </div>
          <div>
            <div className="compare-label">Bài viết hiện tại</div>
            <div className="compare-pane" style={{ background: 'var(--surface)' }}>
              {currentContent}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
