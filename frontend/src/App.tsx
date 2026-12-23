import { useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';
import { PostDetailPage } from './pages/PostDetailPage';

function DashboardPlaceholder() {
  const [postId, setPostId] = useState('');
  const navigate = useNavigate();

  const handleOpen = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = postId.trim();
    if (trimmed) {
      navigate(`/posts/${encodeURIComponent(trimmed)}`);
    }
  };

  return (
    <div className="container">
      <div className="card">
        <h1 className="section-title">Dashboard bài viết</h1>
        <p className="section-subtitle">
          Danh sách bài viết (MX-13) sẽ hiển thị tại đây. Bạn có thể mở nhanh một bài viết bằng ID
          để xem trang Preview:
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
