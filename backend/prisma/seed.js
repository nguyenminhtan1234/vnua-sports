import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { getPool } from '../src/config/db.js';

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
  const pool = getPool();
  try {
    for (const u of SEED_USERS) {
      const passwordHash = await bcrypt.hash(u.password, 10);
      await pool.query(
        `INSERT INTO users (name, email, phone, password_hash, role, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (email) DO NOTHING`,
        [u.name, u.email, u.phone, passwordHash, u.role]
      );
    }
    console.log('Seeded default users successfully');
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
