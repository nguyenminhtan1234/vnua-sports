const jwt = require('jsonwebtoken');
const { sendError } = require('../utils/apiResponse');

/**
 * Xác thực JWT từ header `Authorization: Bearer <token>`.
 */
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 'Vui lòng đăng nhập để tiếp tục.', 401);
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { id, email, role, fullName }
    return next();
  } catch (err) {
    return sendError(res, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.', 401);
  }
}

/**
 * Phân quyền theo vai trò: CUSTOMER, STAFF, OWNER.
 */
function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 'Chưa xác thực người dùng.', 401);
    }
    if (!allowedRoles.includes(req.user.role)) {
      return sendError(res, 'Bạn không có quyền thực hiện thao tác này.', 403);
    }
    return next();
  };
}

module.exports = { authenticate, authorize };
