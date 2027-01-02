# Cơ sở dữ liệu VNUA Sports

Cơ sở dữ liệu `vnua_sports` trên SQL Server gồm 10 bảng.

| Nhóm | Bảng |
| --- | --- |
| Tài khoản | `users` |
| Sân, giá và bảo trì | `fields`, `field_rates`, `maintenance_windows` |
| Đơn đặt sân và ô giờ | `bookings`, `booking_slots` |
| Dịch vụ và chi tiết đơn | `services`, `booking_lines`, `booking_extras` |
| Thanh toán | `payments` |

[Schema Prisma của backend](../backend/prisma/schema.prisma) định nghĩa bốn bảng gốc `users`, `fields`, `bookings` và `booking_slots`. [Script SQL](03_vnua_sports_booking.sql) bổ sung các cột và sáu bảng còn lại. [Schema của Prisma Studio](vnua-view.prisma) mô tả đủ 10 bảng.

Tránh dùng `prisma db push` hoặc reset cơ sở dữ liệu từ schema bốn bảng vì có thể làm mất các bảng và cột bổ sung.
