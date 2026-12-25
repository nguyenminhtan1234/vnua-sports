# Xem bảng CSDL VNUA Sports trên SQL Server

Mỗi máy dùng database `vnua_sports` riêng trong Docker. Git chia sẻ cấu trúc và lệnh cài đặt. Các dòng dữ liệu nhập trên máy khác sẽ không tự xuất hiện sau khi pull.

## Lần đầu sau khi lấy code

Cài Node.js LTS có npm và mở Docker Desktop. Mở PowerShell tại thư mục gốc `vnua-sports`, nơi có `docker-compose.yml`.

```powershell
docker compose up -d
if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
npm ci --prefix backend
node database/studio.mjs --setup
node database/studio.mjs
```

Mở [Prisma Studio trên máy bạn](http://127.0.0.1:5557) khi Terminal báo đã sẵn sàng. Giữ Terminal mở. Nhấn Ctrl+C để dừng Studio. Không cần chạy web, cài SQL Server riêng hoặc SSMS.

- Nếu đã cài dependencies trong backend và có `backend/.env`, có thể bỏ qua bước sao chép và `npm ci`. Kiểm tra `DATABASE_URL` trỏ đến `vnua_sports` trên localhost trong Docker.
- Nếu SQL Server còn khởi động, kiểm tra `docker compose logs --tail 20 sqlserver`, chờ server sẵn sàng rồi chạy lại lệnh có `--setup`.
- Nếu cổng 5557 đang được dùng cho phiên Studio này, mở đường dẫn đang chạy hoặc dừng phiên cũ trước khi mở lại.

## Những lần sau

```powershell
docker compose up -d
node database/studio.mjs
```

## Cách hoạt động

Lệnh `--setup` tạo database nếu thiếu. Khi chưa có bảng trong dbo, lệnh sinh SQL cho 4 bảng gốc từ `backend/prisma/schema.prisma`. Nếu đã có 4 bảng thì giữ nguyên chúng. Tiếp đó, [script nâng cấp](03_vnua_sports_booking.sql) bổ sung các cột và 6 bảng mới. Các file 01 và 02 cho QLSANBONG không thuộc quy trình này.

| Nhóm | Bảng |
| --- | --- |
| Bảng gốc | `users`, `fields`, `bookings`, `booking_slots` |
| Giá sân và dịch vụ | `field_rates`, `services` |
| Chi tiết đơn | `booking_lines`, `booking_extras` |
| Thanh toán và bảo trì | `payments`, `maintenance_windows` |

Lệnh mở Studio dùng [vnua-view.prisma](vnua-view.prisma) và chỉ lắng nghe trên máy hiện tại. Studio cho phép chỉnh sửa dữ liệu thật. Lệnh thiết lập không chạy seed, nên máy mới có thể có đủ bảng nhưng chưa có dòng dữ liệu nào.

Giữ riêng `backend/.env`, bản sao lưu và dữ liệu tài khoản. Tránh chạy `prisma db push` hoặc reset bằng schema BE hiện chỉ có 4 bảng vì có thể làm mất phần mở rộng. Khi thay đổi cấu trúc, cập nhật file xem của Studio tương ứng.
