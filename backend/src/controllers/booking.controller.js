import { bookingService as defaultBookingService } from '../services/booking.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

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
      const booking = await bookingService.createBooking(req.user.id, req.body);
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

  return {
    quoteBooking,
    createBooking,
    getBookingByCode,
  };
}
