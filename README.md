# VNUA SPORTS — Hệ thống quản lý và đặt lịch thuê sân bóng đá

Monorepo cho đồ án môn học (Nhóm 4 thành viên: FE, BE, TEST, DEPLOY).

## Cấu trúc thư mục

```text
vnua-sports/
├── backend/              # Node.js + Express 5 + Prisma 6 + SQL Server 2022 + Redis
│   ├── prisma/           # schema.prisma & seed.js
│   └── src/
│       ├── config/       # Kết nối SQL Server (db.js dùng mssql)
│       ├── controllers/  # auth, field, booking, staff, owner, service
│       ├── middlewares/  # JWT auth, RBAC authorize, error handler (409 Conflict)
│       ├── routes/       # Express routers (/api/*)
│       ├── services/     # pricing.service.js, booking.service.js
│       ├── utils/        # apiResponse.js, bookingCode.js
│       ├── app.js
│       └── server.js
├── frontend/             # HTML/CSS/JS tĩnh (phục vụ chung cổng 3000 qua Express)
│   ├── assets/           # Tài nguyên hình ảnh
│   ├── css/              # Stylesheets
│   ├── data/             # Dữ liệu mẫu tĩnh
│   ├── js/               # Logic giao diện & gọi API (/api/*)
│   ├── pages/            # Các trang con (auth, booking, my-bookings, admin...)
│   └── index.html        # Trang chủ
├── tests/                # concurrency-k6/ & e2e-playwright/
└── docker-compose.yml    # SQL Server 2022 + Redis 7
```

## Khởi chạy nhanh

Dùng `backend/.env` hiện có. Trên máy mới, tạo tệp này với `DATABASE_URL` trỏ đến SQL Server `vnua_sports`, `REDIS_URL` trỏ đến Redis và `JWT_SECRET` riêng cho máy. Không đưa tệp này lên Git.

```bash
# 1. Khởi động SQL Server 2022 & Redis 7
docker compose up -d

# 2. Chỉ khi thiết lập máy mới, sau khi SQL Server đã sẵn sàng
npm ci --prefix backend
npm ci --prefix worker
node database/studio.mjs --setup
npm --prefix backend run prisma:seed

# 3. Backend phục vụ cả giao diện và API trên cổng 3000
npm --prefix backend run dev
```

Lệnh `--setup` tạo đủ 10 bảng. Chỉ chạy seed cho môi trường demo. Nếu đã có dữ liệu, xem [hướng dẫn SQL Server và Prisma Studio](database/README.md) trước khi cập nhật cấu trúc.

Để tự giải phóng khung giờ khi hết hạn đặt cọc, mở thêm một terminal tại thư mục gốc và chạy Worker với Node.js 22 trở lên.

```bash
node --env-file=backend/.env worker/src/index.js
```

Mở trình duyệt tại `http://localhost:3000` (hoặc `http://localhost:3000/pages/auth#login`). Không cần bấm nút Go Live (cổng `5500`) của VS Code để tránh lỗi CORS/404 API.

## Go-Live 1 cổng (Khuyên dùng)

Backend Express đã được cấu hình phục vụ trực tiếp Frontend tại `/` và API tại `/api/*` trên cùng 1 cổng (mặc định `http://localhost:3000`), không còn hardcode URL hay lệch CORS:

```powershell
# Khi đã có đủ bảng, khởi động DB/Redis và Backend phục vụ cả Frontend. Chạy Worker riêng như trên.
.\scripts\start-golive.ps1

# Hoặc chạy kiểm tra tự động (smoke test) sau khi server đã chạy
node scripts/smoke-test.mjs --url http://localhost:3000
```

Khi triển khai với Docker Compose và Nginx trên cổng 80, tạo `.env.staging` riêng trên máy chủ. Đặt `WORKER_STORE_MODE=sqlserver`, `MSSQL_DB=vnua_sports`, `COMPOSE_PROFILES=with-backend` và cấu hình `MSSQL_SA_PASSWORD`, `JWT_SECRET` riêng. Worker mặc định dùng SqlServerBookingStore (`STORE_MODE=sqlserver`), hoặc MemoryBookingStore (`STORE_MODE=memory`) khi chạy test. Kiểm tra SQL Server đã có đủ 10 bảng trước khi nhận đơn.

```bash
docker compose --env-file .env.staging -f docker-compose.yml -f docker-compose.staging.yml --profile with-backend up -d --build
node scripts/smoke-test.mjs --url http://localhost
```

## Tài khoản mẫu (sau khi seed)

| Vai trò | Email | Mật khẩu |
| --- | --- | --- |
| Chủ sân (`OWNER`) | `owner@vnuasports.vn` | `Admin@123` |
| Khách hàng (`CUSTOMER`) | `sinhvien1@vnua.edu.vn` | `User@123` |
