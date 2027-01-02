import jwt from 'jsonwebtoken';
import { AppError } from '../utils/apiResponse.js';
import { isSupportedRole } from '../utils/roles.js';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }
  return secret;
}

export function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError(401, 'Yêu cầu đăng nhập (thiếu Bearer token)'));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new AppError(401, 'Token không hợp lệ'));
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (!isSupportedRole(decoded.role)) {
      return next(new AppError(401, 'Vai trò tài khoản không được hỗ trợ'));
    }
    req.user = {
      id: decoded.sub,
      email: decoded.email,
      role: decoded.role,
    };
    return next();
  } catch {
    return next(new AppError(401, 'Token không hợp lệ hoặc đã hết hạn'));
  }
}

// Chạy sau authenticate để đọc vai trò từ req.user.
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Yêu cầu đăng nhập'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'Bạn không có quyền truy cập chức năng này'));
    }
    return next();
  };
}
