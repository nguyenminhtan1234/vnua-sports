const { sendError } = require('../utils/apiResponse');

function errorMiddleware(err, req, res, _next) {
  console.error('[Error]', err);

  // Prisma P2002: Unique constraint violation (trùng activeSlotKey, email, phone, bookingCode...)
  if (err.code === 'P2002') {
    const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : '';
    if (target.includes('active_slot_key') || target.includes('activeSlotKey')) {
      return sendError(
        res,
        'Khung giờ này vừa có người khác đặt hoặc đang được giữ chỗ. Vui lòng chọn khung giờ khác.',
        409
      );
    }
    return sendError(res, 'Dữ liệu đã tồn tại trong hệ thống.', 409);
  }

  if (err.code === 'P2025') {
    return sendError(res, 'Không tìm thấy dữ liệu yêu cầu.', 404);
  }

  const statusCode = err.statusCode || 500;
  const message = statusCode === 500 ? 'Lỗi hệ thống nội bộ.' : err.message;
  return sendError(res, message, statusCode);
}

module.exports = { errorMiddleware };
