# Kiểm thử VNUA Sports

Chạy các lệnh sau từ thư mục gốc dự án. Cần cài phụ thuộc của backend và worker.

```powershell
npm.cmd --prefix backend test
npm.cmd --prefix worker test
node --env-file=backend/.env backend/test/sqlserver.integration.mjs
```

Bài tích hợp cần SQL Server có đủ bảng của dự án, sân A1 với id 1 và quyền tạo bảng tạm. Mỗi lần chạy tạo tên bảng tạm riêng. Các bảng tạm dùng chung giữa các kết nối của bài test trên SQL Server, tự xóa khi đóng pool. Không dùng dữ liệu khách hay sao chép đơn thật. Bài này kiểm tra 10 yêu cầu đồng thời, dùng mốc thời gian giả lập sau 10 phút để gọi Worker, sau đó thử đặt lại, hoàn cọc, bảo trì, nhận sân sớm, quá giờ chưa trả sân, dịch vụ, thu tiền, báo cáo, tự hết hạn đơn chưa xác nhận và bảo vệ khoản đã cọc.

## Giao diện

Khởi động website ở localhost cổng 3000. Với Chrome và thư viện Node `playwright` đã cài, chạy `node --test tests/e2e-playwright/booking-flow.spec.js`. Mặc định bài test đọc lịch A1 sau 14 ngày và chọn hai ô liên tiếp. Đặt biến môi trường `TEST_CUSTOMER_EMAIL` và `TEST_CUSTOMER_PASSWORD` của tài khoản demo để thử tiếp báo giá và cọc. Bài test dừng trước khi gửi đơn. Có thể đặt `WEB_URL` cho máy chủ kiểm thử khác.

## Kiểm thử tải tùy chọn

Kịch bản `k6 run tests/concurrency-k6/booking-conflict.js` cần `BOOKING_DATE` theo định dạng YYYY-MM-DD, `HOUR` mặc định 18 và `TOKENS` gồm các token khách hàng cách nhau bằng dấu phẩy hoặc một `TOKEN` dùng chung. Chỉ chạy trên môi trường kiểm thử có A1 trống đủ 60 phút. Kịch bản này tạo một đơn QR tạm giữ trên máy chủ đích. Kết quả mong đợi là 1 phản hồi 201 và 9 phản hồi 409.
