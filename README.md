# VNUA SPORTS — Hệ thống quản lý và đặt lịch thuê sân bóng đá

Monorepo cho đồ án môn học (Nhóm 4 thành viên: FE, BE, TEST, DEPLOY).

## Cấu trúc thư mục

```text
vnua-sports/
├── backend/              # Node.js + Express 5 + Prisma 7 + PostgreSQL + Redis
│   ├── prisma/           # schema.prisma & seed.js
│   └── src/
│       ├── config/       # PrismaClient (pg adapter), Redis lock helper
│       ├── controllers/  # auth, field, booking, staff, owner, service
│       ├── jobs/         # releaseExpiredSlots.js (nhả slot Tạm khóa sau 10 phút)
│       ├── middlewares/  # JWT auth, RBAC authorize, error handler (409 Conflict)
│       ├── routes/       # Express routers (/api/*)
│       ├── services/     # pricing.service.js, booking.service.js
│       ├── utils/        # apiResponse.js, bookingCode.js
│       ├── app.js
│       └── server.js
├── frontend/             # React 19 + Vite 8 + Tailwind CSS 4 (#133C26, #1B6B3A, #E9F2EC)
│   └── src/
│       ├── api/          # Axios API client
│       ├── components/   # Layout, ProtectedRoute
│       ├── context/      # AuthContext
│       ├── hooks/        # useAuth
│       └── pages/        # Customer, Staff, Owner screens
├── tests/                # concurrency-k6/ & e2e-playwright/
└── docker-compose.yml    # PostgreSQL 16 + Redis 7
```

## Khởi chạy nhanh

```bash
# 1. Khởi động PostgreSQL & Redis
docker compose up -d

# 2. Backend
cd backend
cp .env.example .env
npx prisma generate
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev

# 3. Frontend
cd frontend
cp .env.example .env
npm run dev
```

## Tài khoản mẫu (sau khi seed)

| Vai trò | Email | Mật khẩu |
| Chủ sân (`OWNER`) | `owner@vnuasports.vn` | `Admin@123` |
| Nhân viên (`STAFF`) | `staff@vnuasports.vn` | `Staff@123` |
| Khách hàng (`CUSTOMER`) | `sinhvien1@vnua.edu.vn` | `User@123` |
