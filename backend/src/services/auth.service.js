import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { query as defaultQuery } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';
import { isSupportedRole } from '../utils/roles.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeUser(row) {
  if (!isSupportedRole(row.role)) {
    throw new AppError(401, 'Vai trò tài khoản không được hỗ trợ');
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone ?? null,
    role: row.role,
  };
}

function signAccessToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }
  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    secret,
    { expiresIn }
  );
}

export function createAuthService(db = { query: defaultQuery }) {
  async function register({ name, email, password, phone }) {
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!trimmedName) {
      throw new AppError(400, 'Họ tên không được để trống');
    }
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      throw new AppError(400, 'Email không hợp lệ');
    }
    if (typeof password !== 'string' || password.length < 6) {
      throw new AppError(400, 'Mật khẩu phải có ít nhất 6 ký tự');
    }

    const existing = await db.query('SELECT id FROM users WHERE email = @p1', [normalizedEmail]);
    if (existing.rows.length > 0) {
      throw new AppError(409, 'Email đã được đăng ký');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const phoneValue = typeof phone === 'string' && phone.trim() ? phone.trim() : null;

    // Đăng ký công khai chỉ tạo tài khoản khách, kể cả khi yêu cầu có gửi vai trò.
    const inserted = await db.query(
      `INSERT INTO users (name, email, phone, password_hash, role, created_at, updated_at)
       OUTPUT INSERTED.id, INSERTED.name, INSERTED.email, INSERTED.phone, INSERTED.role
       VALUES (@p1, @p2, @p3, @p4, 'CUSTOMER', GETDATE(), GETDATE())`,
      [trimmedName, normalizedEmail, phoneValue, passwordHash]
    );

    const user = sanitizeUser(inserted.rows[0]);
    const accessToken = signAccessToken(user);
    return { accessToken, user };
  }

  async function login({ email, password }) {
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!EMAIL_REGEX.test(normalizedEmail) || typeof password !== 'string' || !password) {
      throw new AppError(400, 'Email và mật khẩu là bắt buộc');
    }

    const found = await db.query(
      'SELECT id, name, email, phone, password_hash, role FROM users WHERE email = @p1',
      [normalizedEmail]
    );

    if (found.rows.length === 0) {
      throw new AppError(401, 'Email hoặc mật khẩu không đúng');
    }

    const row = found.rows[0];
    const isMatch = await bcrypt.compare(password, row.password_hash);
    if (!isMatch) {
      throw new AppError(401, 'Email hoặc mật khẩu không đúng');
    }

    const user = sanitizeUser(row);
    const accessToken = signAccessToken(user);
    return { accessToken, user };
  }

  async function getCurrentUser(userId) {
    const found = await db.query(
      'SELECT id, name, email, phone, role FROM users WHERE id = @p1',
      [userId]
    );

    if (found.rows.length === 0) {
      throw new AppError(401, 'Tài khoản không tồn tại');
    }

    return sanitizeUser(found.rows[0]);
  }

  return {
    register,
    login,
    getCurrentUser,
  };
}

export const authService = createAuthService();
