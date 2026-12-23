import { AlarmClock, Image as ImageIcon } from 'lucide-react';
import { useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';
import { listMockPosts } from './api/mockPosts';
import { PostDetailPage } from './pages/PostDetailPage';

function DashboardPlaceholder() {
  const [postId, setPostId] = useState('');
  const navigate = useNavigate();
  const demoPosts = listMockPosts();

  const handleOpen = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = postId.trim();
    if (trimmed) {
      navigate(`/posts/${encodeURIComponent(trimmed)}`);
    }
  };

  return (
    <div className="container">
      <div className="stack">
        <div className="card">
          <div className="section-header">
            <div>
              <h1 className="section-title">Dashboard bài viết (Mock Demo — chờ MX-06..08 & MX-13)</h1>
              <p className="section-subtitle">
                Chọn nhanh một bài viết mẫu bên dưới để test toàn bộ luồng Preview, Copy Image, X
                Web Intent, Báo thức và Trạng thái ngay trên trình duyệt:
              </p>
            </div>
          </div>

          <div className="stack" style={{ marginTop: 12 }}>
            {demoPosts.map((item) => (
              <Link key={item.id} to={`/posts/${item.id}`} className="card demo-post-card">
                <div className="post-meta" style={{ marginBottom: 6 }}>
                  <span className={`badge badge-${item.status}`}>{item.status}</span>
                  {item.isDuplicate && <span className="badge badge-duplicate">Nghi trùng lặp</span>}
                  <strong style={{ fontSize: 14 }}>{item.authorName}</strong>
                  <span className="meta-item">
                    <ImageIcon size={13} /> {item.attachments.length} tệp
                  </span>
                  {item.alarm?.isEnabled && (
                    <span className="meta-item">
                      <AlarmClock size={13} /> {item.alarm.alarmTime}
                    </span>
                  )}
                </div>
                <div className="demo-post-preview">{item.finalContent}</div>
              </Link>
            ))}
          </div>
        </div>

        <div className="card">
          <h2 className="section-title">Mở bài viết thật theo UUID</h2>
          <p className="section-subtitle">
            Khi Backend đã có API <code>GET /api/posts/:id</code>, nhập UUID bài viết thật để mở:
          </p>
          <form onSubmit={handleOpen} className="inline-form">
            <input
              className="input"
              placeholder="Nhập UUID bài viết (vd: /posts/:id)"
              value={postId}
              onChange={(e) => setPostId(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              Mở Preview
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function App() {
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            Mezon → X Sync
          </Link>
        </div>
      </header>

      <main>
        <Routes>
          <Route path="/" element={<DashboardPlaceholder />} />
          <Route path="/posts/:id" element={<PostDetailPage />} />
        </Routes>
      </main>
    </>
  );
}
