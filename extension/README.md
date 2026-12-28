# Mezon → X Sync Helper (Chrome / Edge Extension)

Extension nội bộ (Manifest V3) giúp bỏ qua hoàn toàn giới hạn CORS của `cdn.mezon.ai` mà **không cần server media proxy**:

- **Mở X & tự đính kèm ảnh (tối đa 10 ảnh)**: bấm 1 nút tại trang Post Detail để mở khung soạn thảo X với sẵn text và toàn bộ ảnh đã gắn sẵn.
- **Copy ảnh 1-click**: tải byte ảnh trực tiếp từ `cdn.mezon.ai` qua extension rồi ghi thẳng vào Clipboard.
- **Tải ảnh đúng tên gốc**: không bị trình duyệt mở tab mới vì CORS.

Hỗ trợ sẵn cho cả môi trường local (`http://localhost/*`, `http://127.0.0.1/*`) và production (`https://mezon-x-sync.vercel.app/*`).

## Cách cài đặt (30 giây)

1. Mở Chrome hoặc Edge, truy cập `chrome://extensions` (hoặc `edge://extensions`).
2. Bật công tắc **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục `extension/` này.
4. Reload lại trang `https://mezon-x-sync.vercel.app/` (hoặc `http://localhost:5173`).

> Lưu ý: Hộp thoại đăng nhập HTTP Basic Auth khi mở `https://mezon-x-sync.vercel.app/` không ảnh hưởng gì tới extension. Sau khi đăng nhập vào trang, extension sẽ tự động kích hoạt.
