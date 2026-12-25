# VNUA SPORTS — Hệ thống quản lý và đặt lịch thuê sân bóng đá

Monorepo cho đồ án môn học (Nhóm 4 thành viên: FE, BE, TEST, DEPLOY).

## Cấu trúc thư mục

```text
vnua-sports/
├── backend/              # Node.js + Express 5 + Prisma 6 + SQL Server 2022 + Redis
│   ├── prisma/           # schema.prisma & seed.js
│   └── src/
│       ├── config/       # PrismaClient, Redis lock helper
│       ├── controllers/  # auth, field, booking, staff, owner, service
│       ├── jobs/         # releaseExpiredSlots.js (nhả slot Tạm khóa sau 10 phút)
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

```bash
# 1. Khởi động SQL Server 2022 & Redis 7
docker compose up -d

# 2. Backend (kiêm phục vụ Frontend trên cùng cổng 3000)
cd backend
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev
```

Mở trình duyệt tại `http://localhost:3000` (hoặc `http://localhost:3000/pages/auth#login`). Không cần bấm nút Go Live (cổng `5500`) của VS Code để tránh lỗi CORS/404 API.

## Go-Live 1 cổng (Khuyên dùng)

Backend Express đã được cấu hình phục vụ trực tiếp Frontend tại `/` và API tại `/api/*` trên cùng 1 cổng (mặc định `http://localhost:3000`), không còn hardcode URL hay lệch CORS:

```powershell
# Khởi động toàn bộ (DB/Redis + Backend + Frontend chung 1 cổng)
.\scripts\start-golive.ps1

# Hoặc chạy kiểm tra tự động (smoke test) sau khi server đã chạy
node scripts/smoke-test.mjs --url http://localhost:3000
```

Khi triển khai với Docker Compose & Nginx (1 cổng `80`), sao chép `.env.staging.example` thành `.env.staging` rồi chạy:

```bash
docker compose --env-file .env.staging -f docker-compose.staging.yml --profile with-backend up -d --build
node scripts/smoke-test.mjs --url http://localhost
```

## Tài khoản mẫu (sau khi seed)

| Vai trò | Email | Mật khẩu |
| Chủ sân (`OWNER`) | `owner@vnuasports.vn` | `Admin@123` |
| Nhân viên (`STAFF`) | `staff@vnuasports.vn` | `Staff@123` |
| Khách hàng (`CUSTOMER`) | `sinhvien1@vnua.edu.vn` | `User@123` |
