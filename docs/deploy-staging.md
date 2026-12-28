# Triển khai Staging & Phối hợp Worker Giải phóng Slot

Tài liệu này mô tả cấu hình **Deploy môi trường Staging** cho nhánh `staging` và **hợp đồng dữ liệu giữa Backend (BE) và Worker/Cronjob** trên **SQL Server 2022** để hủy đơn quá hạn mà không giải phóng nhầm lượt đặt hợp lệ.

---

## 1. Luồng CI/CD nhánh Staging

Workflow được định nghĩa tại `.github/workflows/deploy-staging.yml`, chạy khi có `push` lên nhánh `staging` hoặc chạy tay qua `workflow_dispatch`:

1. **Job `verify` (CI kiểm tra trên mọi `push` và `workflow_dispatch`):**
   - Kiểm tra hợp đồng API `docs/openapi.yaml` bằng `node scripts/validate-openapi.mjs`.
   - Chạy bộ test của worker (`node --test worker/test/*.test.js`).
   - Kiểm tra cấu hình `docker compose -f docker-compose.yml -f docker-compose.staging.yml config -q`.
2. **Job `deploy-staging` (hiện chỉ kích hoạt khi chạy tay qua `workflow_dispatch`):**
   - Sử dụng `concurrency: deploy-staging` (`cancel-in-progress: false`) để tránh 2 lần deploy đè nhau.
   - SSH vào VPS Staging, đồng bộ mã nguồn nhánh `staging`, cập nhật các container (SQL Server 2022, `redis`, `frontend`, `worker`, và `backend` khi bật/chạy profile tương ứng).

### GitHub Secrets & Environment cần cấu hình

Trong GitHub Repository → **Settings → Environments → `staging`** (hoặc Repository Secrets), khai báo:

| Secret | Mô tả | Ví dụ |
| --- | --- | --- |
| `STAGING_HOST` | IP hoặc tên miền VPS Staging | `103.x.x.x` |
| `STAGING_PORT` | Cổng SSH (mặc định `22` nếu bỏ trống) | `22` |
| `STAGING_USER` | Tài khoản SSH có quyền chạy Docker | `deploy` |
| `STAGING_SSH_KEY` | Private key SSH (PEM/OpenSSH) | `-----BEGIN OPENSSH PRIVATE KEY----- ...` |
| `STAGING_APP_DIR` | Thư mục chứa repo trên VPS Staging | `/opt/vnua-sports` |

### Chuẩn bị VPS Staging lần đầu

```bash
# Trên VPS Staging
git clone -b staging [https://github.com/nguyenminhtan1234/vnua-sports.git](https://github.com/nguyenminhtan1234/vnua-sports.git) /opt/vnua-sports
cd /opt/vnua-sports
cp .env.staging.example .env.staging
# Chỉnh sửa mật khẩu SQL Server 2022, JWT_SECRET và biến môi trường trong .env.staging

docker compose --env-file .env.staging -f docker-compose.yml -f docker-compose.staging.yml up -d --build
```

> **Ghi chú về `backend/` và `profiles`:**
> `backend/` đã có đầy đủ mã nguồn Node.js/Express (kết nối SQL Server qua thư viện `mssql`). Nếu `docker-compose.staging.yml` vẫn còn đặt `profiles: ["with-backend"]` cho service `backend`, hãy bật `COMPOSE_PROFILES=with-backend` trong `.env.staging` hoặc gỡ thuộc tính `profiles` trong file compose khi đã có `backend/Dockerfile`.

> **Ghi chú về Redis:**
> Container `redis` hiện vẫn chạy cùng stack và `/api/health` kiểm tra kết nối TCP tới `REDIS_URL` (mặc định cổng `6379`, báo `degraded` nếu Redis mất kết nối), nhưng `backend/` chưa cài Redis client và chưa dùng Redis để khóa slot hay cache.

---

## 2. Hợp đồng thống nhất BE ↔ Worker (Hủy đơn quá hạn)

Để **tránh giải phóng nhầm lượt đặt hợp lệ**, BE và Worker thống nhất chặt chẽ quy ước trạng thái và khóa slot trên **SQL Server 2022**.

### Quy ước trạng thái đơn (`BookingStatus`)

| Trạng thái | Ý nghĩa | Worker có được hủy? |
| --- | --- | --- |
| `TEMP_LOCKED` | Đơn tạm khóa giữ slot chờ thanh toán QR (`hold_expires_at` = thời điểm tạo + 10 phút) | **CÓ, chỉ khi `hold_expires_at <= @cutoff`** |
| `PENDING_CONFIRMATION` | Khách đặt thanh toán tại sân, chờ nhân viên xác nhận | **CÓ, chỉ khi `ISNULL(paid, 0) = 0` và đã hết giờ thuê (theo múi giờ UTC+7)** |
| `CONFIRMED` | Đã xác nhận & đã đặt cọc | **KHÔNG** |
| `IN_USE` | Đang sử dụng sân | **KHÔNG** |
| `PENDING_PAYMENT` | Đã trả sân, chờ thu phần còn lại | **KHÔNG** |
| `COMPLETED` | Đã hoàn thành & thanh toán đủ | **KHÔNG** |
| `CANCELLED` | Đã hủy bởi người dùng / nhân viên | **KHÔNG** |
| `EXPIRED` | Đã hết hạn do Worker hủy | **KHÔNG** (đã xử lý) |

### Quy ước bảng & khóa chống trùng lịch (`SQL Server 2022`)

1. **`bookings`:**
   - Dùng các cột chính cho Worker: `id`, `code` (unique), `status`, `hold_expires_at`, `paid`, `booking_date`, `start_hour`, `minutes`, `cancel_reason`, `updated_at`.
   - Khuyến nghị có index hỗ trợ truy vấn theo `(status, hold_expires_at)`.
2. **`booking_slots`:**
   - Gồm `booking_id` (FK → `bookings.id`) và `active_slot_key` (unique cho các giá trị khác `NULL`).
   - Khi slot đang được giữ/đặt, BE ghi `active_slot_key`.
   - Khi đơn chuyển sang `CANCELLED` hoặc `EXPIRED`, `active_slot_key` được đặt về `NULL` để mở lại slot ngay lập tức mà vẫn giữ lịch sử slot của đơn cũ.

### Cơ chế chống race condition giữa Thanh toán QR (BE) và Hết hạn (Worker)

Worker (`worker/src/stores/sqlServerStore.js`, mặc định `STORE_MODE=sqlserver`; `STORE_MODE=memory` dùng cho kiểm thử) thực thi **trong 1 transaction SQL Server (`mssql.Transaction`)**:

```sql
-- Bước 1: Chuyển trạng thái sang EXPIRED và lấy danh sách id, code bị hết hạn
UPDATE bookings
SET status = @expiredStatus,
    cancel_reason = CASE WHEN status = 'PENDING_CONFIRMATION'
                         THEN N'Hết giờ thuê khi chưa xác nhận và chưa cọc' ELSE @cancelReason END,
    updated_at = SYSUTCDATETIME()
OUTPUT INSERTED.id, INSERTED.code
WHERE (status = @tempLockedStatus AND hold_expires_at <= @cutoff)
   OR (status = 'PENDING_CONFIRMATION' AND ISNULL(paid, 0) = 0
       AND DATEADD(minute, CAST(start_hour * 60 AS int) + minutes,
           TRY_CONVERT(datetime2, booking_date, 23)) <= DATEADD(hour, 7, @cutoff));

-- Bước 2: Giải phóng active_slot_key cho các đơn vừa chuyển sang EXPIRED
UPDATE booking_slots
SET active_slot_key = NULL
OUTPUT DELETED.active_slot_key
WHERE booking_id IN (@id0, @id1, ...)
  AND active_slot_key IS NOT NULL;
```

- Nếu khách thanh toán QR thành công ngay trước mili-giây Worker chạy (BE đã cập nhật trạng thái đơn ra khỏi `TEMP_LOCKED`), câu lệnh `UPDATE ... WHERE status = @tempLockedStatus` sẽ **không khớp** dòng đó → không bao giờ chuyển nhầm đơn đã xác nhận thành `EXPIRED` và không nhả nhầm `active_slot_key`.
- Khi BE xử lý callback/mô phỏng thanh toán QR (ví dụ `POST /bookings/{code}/simulate-qr`), cần ràng buộc điều kiện đơn còn ở `TEMP_LOCKED` và `hold_expires_at` chưa hết hạn để tránh xác nhận thanh toán cho đơn đã `EXPIRED`.