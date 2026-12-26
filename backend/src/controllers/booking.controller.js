import { bookingService as defaultBookingService } from '../services/booking.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

function getIdempotencyKey(req) {
  return req.get?.('Idempotency-Key') ?? req.headers?.['idempotency-key'] ?? req.body?.requestId;
}

export function createBookingController(bookingService = defaultBookingService) {
  async function quoteBooking(req, res, next) {
    try {
      const quote = await bookingService.quoteBooking(req.body || {});
      return sendSuccess(res, 200, 'Tính giá đặt sân thành công', quote);
    } catch (err) {
      return next(err);
    }
  }

  async function createBooking(req, res, next) {
    try {
      const booking = await bookingService.createBooking(req.user.id, req.body || {});
      return sendSuccess(res, 201, 'Tạo đơn đặt sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function getBookingByCode(req, res, next) {
    try {
      const booking = await bookingService.getBookingByCode(req.params.code, req.user);
      return sendSuccess(res, 200, 'Lấy chi tiết đơn đặt sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function listBookings(req, res, next) {
    try {
      const bookings = await bookingService.listBookings(
        {
          status: req.query?.status,
          date: req.query?.date,
          fieldId: req.query?.fieldId,
        },
        req.user
      );
      return sendSuccess(res, 200, 'Lấy danh sách đơn đặt sân thành công', bookings);
    } catch (err) {
      return next(err);
    }
  }

  async function getMyBookings(req, res, next) {
    try {
      const bookings = await bookingService.getMyBookings(req.user.id);
      return sendSuccess(res, 200, 'Lấy danh sách đơn của tôi thành công', bookings);
    } catch (err) {
      return next(err);
    }
  }

  async function confirmQrPayment(req, res, next) {
    try {
      const booking = await bookingService.confirmQrPayment(
        req.params.code,
        req.user,
        getIdempotencyKey(req)
      );
      return sendSuccess(res, 200, 'Xác nhận thanh toán cọc QR thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function simulateQrPayment(req, res, next) {
    try {
      const booking = await bookingService.simulateQrPayment(
        req.params.code,
        req.user,
        getIdempotencyKey(req)
      );
      return sendSuccess(res, 200, 'Mô phỏng thanh toán cọc QR thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function confirmBooking(req, res, next) {
    try {
      const booking = await bookingService.confirmBooking(req.params.code, req.user);
      return sendSuccess(res, 200, 'Xác nhận đơn đặt sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function recordDeposit(req, res, next) {
    try {
      const booking = await bookingService.recordDeposit(
        req.params.code,
        req.user,
        req.body || {},
        req.get?.('Idempotency-Key') ?? req.headers?.['idempotency-key']
      );
      return sendSuccess(res, 200, 'Nhận cọc thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function checkInBooking(req, res, next) {
    try {
      const booking = await bookingService.checkInBooking(req.params.code, req.user);
      return sendSuccess(res, 200, 'Nhận sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function updateOnsiteExtras(req, res, next) {
    try {
      const booking = await bookingService.updateOnsiteExtras(
        req.params.code,
        req.user,
        req.body || {}
      );
      return sendSuccess(res, 200, 'Cập nhật dịch vụ phát sinh thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function checkOutBooking(req, res, next) {
    try {
      const booking = await bookingService.checkOutBooking(req.params.code, req.user);
      return sendSuccess(res, 200, 'Trả sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function collectPayment(req, res, next) {
    try {
      const booking = await bookingService.collectPayment(
        req.params.code,
        req.user,
        req.body || {},
        req.get?.('Idempotency-Key') ?? req.headers?.['idempotency-key']
      );
      return sendSuccess(res, 200, 'Thu nốt tiền sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function cancelBooking(req, res, next) {
    try {
      const booking = await bookingService.cancelBooking(
        req.params.code,
        req.user,
        req.body || {},
        req.get?.('Idempotency-Key') ?? req.headers?.['idempotency-key']
      );
      return sendSuccess(res, 200, 'Hủy đơn đặt sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  return {
    quoteBooking,
    createBooking,
    getBookingByCode,
    listBookings,
    getMyBookings,
    confirmQrPayment,
    simulateQrPayment,
    confirmBooking,
    recordDeposit,
    checkInBooking,
    updateOnsiteExtras,
    checkOutBooking,
    collectPayment,
    cancelBooking,
  };
}
