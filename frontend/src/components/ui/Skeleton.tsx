export function PostListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="post-list" aria-busy="true" aria-label="Đang tải danh sách bài viết">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="post-list-item" style={{ cursor: 'default' }}>
          <div className="post-item-left">
            <div className="skeleton" style={{ width: 32, height: 32, borderRadius: 999 }} />
          </div>
          <div className="post-item-center">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div className="skeleton" style={{ width: 110, height: 14 }} />
              <div className="skeleton" style={{ width: 68, height: 20 }} />
              <div className="skeleton" style={{ width: 92, height: 12 }} />
            </div>
            <div className="skeleton" style={{ width: '88%', height: 14, marginTop: 4 }} />
            <div className="skeleton" style={{ width: '56%', height: 12 }} />
          </div>
          <div className="post-item-right">
            <div className="skeleton" style={{ width: 44, height: 44, borderRadius: 8 }} />
            <div className="skeleton" style={{ width: 76, height: 30, borderRadius: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PostGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="post-grid" aria-busy="true" aria-label="Đang tải lưới bài viết">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="post-grid-item" style={{ cursor: 'default' }}>
          <div className="skeleton" style={{ width: '100%', aspectRatio: '16 / 9', borderRadius: 0 }} />
          <div className="grid-card-body">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div className="skeleton" style={{ width: 26, height: 26, borderRadius: 999 }} />
              <div className="skeleton" style={{ width: 100, height: 14 }} />
            </div>
            <div className="skeleton" style={{ width: '92%', height: 14 }} />
            <div className="skeleton" style={{ width: '70%', height: 14 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DetailStudioSkeleton() {
  return (
    <div className="stack" aria-busy="true" aria-label="Đang tải không gian biên tập">
      <div className="doc-header">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div className="skeleton" style={{ width: 32, height: 32, borderRadius: 999 }} />
          <div className="skeleton" style={{ width: 160, height: 18 }} />
          <div className="skeleton" style={{ width: 76, height: 22 }} />
        </div>
        <div className="skeleton" style={{ width: 120, height: 24 }} />
      </div>
      <div className="studio-grid">
        <div className="card stack">
          <div className="skeleton" style={{ width: 160, height: 18 }} />
          <div className="skeleton" style={{ width: '100%', height: 200 }} />
        </div>
        <div className="card stack">
          <div className="skeleton" style={{ width: 140, height: 18 }} />
          <div className="skeleton" style={{ width: '100%', height: 260 }} />
        </div>
        <div className="card stack">
          <div className="skeleton" style={{ width: 140, height: 18 }} />
          <div className="skeleton" style={{ width: '100%', height: 42 }} />
          <div className="skeleton" style={{ width: '100%', height: 180 }} />
        </div>
      </div>
    </div>
  );
}
