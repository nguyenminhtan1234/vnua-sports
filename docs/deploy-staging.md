# Triển khai Staging & Phối hợp Worker Giải phóng Slot

Tài liệu này mô tả cấu hình **Deploy tự động lên môi trường Staging** khi nhánh `staging` thay đổi và **hợp đồng dữ liệu giữa Backend (BE) và Worker/Cronjob** để hủy đơn tạm khóa quá hạn mà không giải phóng nhầm lượt đặt hợp lệ.

---

## 1. Luồng tự động triển khai Staging (CI/CD)

Workflow được định nghĩa tại `.github/workflows/deploy-staging.yml`, kích hoạt mỗi khi có `push` lên nhánh `staging` (hoặc chạy tay qua `workflow_dispatch`):

1. **Job `verify` (CI kiểm tra trước khi deploy):**
   - Kiểm tra cấu trúc hợp đồng API `docs/openapi.yaml` bằng `scripts/validate-openapi.mjs`.
   - Chạy toàn bộ unit/integration tests của worker (`node --test` trong `worker/`) để xác nhận logic hủy đơn tạm khóa quá hạn và mở lại slot hoạt động chính xác.
   - Kiểm tra cấu hình `docker compose -f docker-compose.yml -f docker-compose.staging.yml config -q`.
2. **Job `deploy-staging` (chạy sau khi `verify` đạt):**
   - Sử dụng `concurrency: deploy-staging` (`cancel-in-progress: false`) để tránh 2 lần deploy đè nhau.
   - SSH vào VPS Staging, đồng bộ mã nguồn nhánh `staging`, dựng/cập nhật lại các container (`postgres`, `redis`, `frontend`, `worker`, và `backend` khi bật profile `with-backend`).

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
git clone -b staging https://github.com/nguyenminhtan1234/vnua-sports.git /opt/vnua-sports
cd /opt/vnua-sports
cp .env.staging.example .env.staging
# Chỉnh sửa mật khẩu DB & biến môi trường trong .env.staging

docker compose --env-file .env.staging -f docker-compose.yml -f docker-compose.staging.yml up -d --build
```

> **Lưu ý khi Backend có mã nguồn trong `backend/`:**
> Hiện `backend/` đang trống (`.gitkeep`), nên service `backend` trong `docker-compose.staging.yml` đang đặt `profiles: ["with-backend"]` để không làm lỗi bước build staging hiện tại. Khi đội BE đẩy `backend/Dockerfile` và mã nguồn vào `backend/`, chỉ cần bỏ `profiles` (hoặc đặt `COMPOSE_PROFILES=with-backend` trong `.env.staging`).

---

## 2. Hợp đồng thống nhất BE ↔ Worker (Hủy đơn tạm khóa quá hạn)

Để **tránh giải phóng nhầm lượt đặt hợp lệ**, BE và Worker thống nhất chặt chẽ quy ước bảng và trạng thái sau:

### Quy ước trạng thái đơn (`BookingStatus`)

| Trạng thái | Ý nghĩa | Worker có được hủy? |
| --- | --- | --- |
| `TEMP_LOCKED` | Đơn tạm khóa giữ slot chờ thanh toán QR (có `hold_expires_at = created_at + 10 phút`) | **CÓ, chỉ khi `hold_expires_at < NOW()`** |
| `PENDING_CONFIRMATION` | Khách đặt thanh toán tại sân, chờ nhân viên xác nhận | **KHÔNG** |
| `CONFIRMED` | Đã xác nhận & đã đặt cọc | **KHÔNG** |
| `IN_USE` | Đang sử dụng sân | **KHÔNG** |
| `PENDING_PAYMENT` | Đã trả sân, chờ thu phần còn lại | **KHÔNG** |
| `COMPLETED` | Đã hoàn thành & thanh toán đủ | **KHÔNG** |
| `CANCELLED` | Đã hủy bởi người dùng / nhân viên | **KHÔNG** |
| `EXPIRED` | Đã hết hạn tạm khóa do Worker hủy | **KHÔNG** (đã xử lý) |

### Quy ước bảng & khóa chống trùng lịch (`PostgreSQL`)

1. **`bookings`:**
   - `id` (PK), `code` (unique, vd `VNUA-1001`), `status` (`varchar`/`enum`), `hold_expires_at` (`timestamptz`, nullable), `cancel_reason` (`text`), `updated_at` (`timestamptz`).
   - Index khuyến nghị cho BE: `(status, hold_expires_at)`.
2. **`booking_slots`:**
   - `id` (PK), `booking_id` (FK → `bookings.id`), `field_id`, `booking_date`, `hour_slot` / `time_slot_id`.
   - `active_slot_key` (`varchar`, **UNIQUE**, cho phép nhiều `NULL`):
     - Khi slot đang được giữ/đặt (`TEMP_LOCKED`, `PENDING_CONFIRMATION`, `CONFIRMED`, `IN_USE`, `COMPLETED`), BE ghi `active_slot_key = "${fieldId}_${YYYY-MM-DD}_${hourSlot}"`.
     - Khi đơn chuyển sang `CANCELLED` hoặc `EXPIRED`, `active_slot_key` được đặt về `NULL` → slot được mở lại ngay lập tức cho người khác đặt, nhưng vẫn giữ lịch sử slot của đơn cũ.

### Cơ chế chống race condition giữa Thanh toán QR (BE) và Hết hạn (Worker)

Worker (`worker/src/stores/postgresStore.js`) thực thi **trong 1 transaction PostgreSQL duy nhất** bằng CTE nguyên tử:

```sql
WITH expired AS (
  UPDATE bookings
  SET status = 'EXPIRED',
      cancel_reason = $2,
      updated_at = NOW()
  WHERE status = 'TEMP_LOCKED'
    AND hold_expires_at < $1
  RETURNING id, code
),
released AS (
  UPDATE booking_slots
  SET active_slot_key = NULL
  WHERE booking_id IN (SELECT id FROM expired)
    AND active_slot_key IS NOT NULL
  RETURNING active_slot_key
)
SELECT ...
```

- Nếu khách thanh toán QR thành công ngay trước mili-giây worker chạy (BE đã cập nhật `status = 'CONFIRMED'` trong row lock), câu lệnh `UPDATE ... WHERE status = 'TEMP_LOCKED'` của Worker sẽ **không khớp** dòng đó → không bao giờ chuyển nhầm đơn `CONFIRMED` thành `EXPIRED` và không bao giờ nhả nhầm `active_slot_key` của đơn hợp lệ.
- Khi BE xử lý callback/mô phỏng QR (`POST /bookings/{code}/simulate-qr`), BE cũng cần dùng điều kiện `WHERE code = $1 AND status = 'TEMP_LOCKED' AND hold_expires_at >= NOW()` để tránh xác nhận thanh toán cho đơn đã `EXPIRED`.
