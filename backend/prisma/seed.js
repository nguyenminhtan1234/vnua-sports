import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { getPool, query } from '../src/config/db.js';
import { seedCatalog } from './seedCatalog.js';

const SEED_USERS = [
  {
    name: 'Chủ sân VNUA',
    email: 'owner@vnuasports.vn',
    phone: '0901000001',
    password: 'Admin@123',
    role: 'OWNER',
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

    await seedCatalog({ query: (text, params) => query(text, params, pool) });
    console.log('Seeded default users, fields and services into SQL Server successfully');
  } finally {
    await pool.close();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
