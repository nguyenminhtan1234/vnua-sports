import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { getPool, query } from '../src/config/db.js';

const SEED_USERS = [
  {
    name: 'Chủ sân VNUA',
    email: 'owner@vnuasports.vn',
    phone: '0901000001',
    password: 'Admin@123',
    role: 'OWNER',
  },
  {
    name: 'Nhân viên Quầy',
    email: 'staff@vnuasports.vn',
    phone: '0901000002',
    password: 'Staff@123',
    role: 'STAFF',
  },
  {
    name: 'Nguyễn Minh Anh',
    email: 'sinhvien1@vnua.edu.vn',
    phone: '0900000000',
    password: 'User@123',
    role: 'CUSTOMER',
  },
];

async function seed() {
  const pool = await getPool();
  try {
    for (const u of SEED_USERS) {
      const passwordHash = await bcrypt.hash(u.password, 10);
      await query(
        `IF NOT EXISTS (SELECT 1 FROM users WHERE email = @p2)
         BEGIN
           INSERT INTO users (name, email, phone, password_hash, role, created_at, updated_at)
           VALUES (@p1, @p2, @p3, @p4, @p5, GETDATE(), GETDATE())
         END`,
        [u.name, u.email, u.phone, passwordHash, u.role],
        pool
      );
    }

    await query(
      `IF NOT EXISTS (SELECT 1 FROM fields WHERE id = 1)
       BEGIN
         SET IDENTITY_INSERT fields ON;
         INSERT INTO fields (id, name, type, status, created_at, updated_at)
         VALUES (1, N'Sân 7 người - A1', '7v7', 'AVAILABLE', GETDATE(), GETDATE());
         SET IDENTITY_INSERT fields OFF;
       END`,
      [],
      pool
    );

    console.log('Seeded default users and field into SQL Server successfully');
  } finally {
    await pool.close();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
