# Mezon → X Sync (Web Intent)

Monorepo gồm:
- `/backend`: NestJS + Prisma (PostgreSQL) + Mezon SDK + `@nestjs/schedule`
- `/frontend`: ReactJS + Vite + React Router

## Tính năng chính
- Lắng nghe tin nhắn mới trên các channel Mezon cấu hình (`MEZON_LISTEN_CHANNEL_IDS`).
- Chống trùng lặp 3 lớp:
  1. `mezon_message_id` `UNIQUE` (chống lưu trùng event).
  2. `content_hash` SHA-256 trên nội dung chuẩn hóa (`is_duplicate` + `duplicate_of_id`).
  3. `last_triggered_at` chống bắn báo thức trùng trong cùng 1 phút.
- Dashboard (`/`) hiển thị danh sách bài mới nhất, lọc theo trạng thái và cảnh báo trùng lặp.
- Trang Preview (`/posts/:id`) cho phép sửa `final_content` (đếm 280 ký tự), checkbox thêm URL, copy ảnh qua proxy `/api/media/proxy` (convert PNG qua canvas), mở X Web Intent (`https://x.com/intent/tweet`), và hẹn giờ báo thức tag `@người_đăng` trên Mezon.

## Cài đặt & Chạy local

1. Khởi tạo PostgreSQL:
```bash
docker compose up -d
cp .env.example backend/.env
```

2. Cài đặt dependencies & tạo Prisma client + migration:
```bash
npm --prefix backend install
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:migrate
npm --prefix frontend install
```

3. Chạy dev:
```bash
npm run dev:backend
npm run dev:frontend
```
