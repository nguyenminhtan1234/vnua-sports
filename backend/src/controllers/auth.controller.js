const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { prisma } = require('../config/prisma');
const { sendSuccess, sendError } = require('../utils/apiResponse');

async function register(req, res, next) {
  try {
    const { fullName, email, phone, password } = req.body;
    if (!fullName || !email || !phone || !password) {
      return sendError(res, 'Vui lòng nhập đầy đủ họ tên, email, số điện thoại và mật khẩu.', 400);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { fullName, email, phone, passwordHash, role: 'CUSTOMER' },
      select: { id: true, fullName: true, email: true, phone: true, role: true, createdAt: true },
    });

    return sendSuccess(res, user, 'Đăng ký tài khoản thành công.', 201);
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return sendError(res, 'Vui lòng nhập email và mật khẩu.', 400);
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.isActive) {
      return sendError(res, 'Email hoặc mật khẩu không chính xác.', 401);
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return sendError(res, 'Email hoặc mật khẩu không chính xác.', 401);
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, fullName: user.fullName },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    return sendSuccess(
      res,
      {
        token,
        user: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone,
          role: user.role,
        },
      },
      'Đăng nhập thành công.'
    );
  } catch (err) {
    return next(err);
  }
}

async function me(req, res, next) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, fullName: true, email: true, phone: true, role: true, createdAt: true },
    });
    return sendSuccess(res, user);
  } catch (err) {
    return next(err);
  }
}

module.exports = { register, login, me };
