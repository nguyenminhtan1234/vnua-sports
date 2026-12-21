import { sendError } from '../utils/apiResponse.js';

export function notFoundHandler(_req, res) {
  return sendError(res, 404, 'Endpoint không tồn tại');
}

export function errorHandler(err, _req, res, _next) {
  // SQL Server unique constraint violation (2627 = PK/UNIQUE, 2601 = unique index)
  if (err?.number === 2627 || err?.number === 2601 || err?.code === '23505') {
    return sendError(res, 409, 'Dữ liệu đã tồn tại');
  }

  const statusCode = err?.statusCode || 500;
  const message =
    statusCode >= 500 ? 'Lỗi hệ thống nội bộ' : err.message || 'Yêu cầu không hợp lệ';

  return sendError(res, statusCode, message, err?.errors);
}
