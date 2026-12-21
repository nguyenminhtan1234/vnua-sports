import { bookingService as defaultBookingService } from '../services/booking.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export function createBookingController(bookingService = defaultBookingService) {
  async function createBooking(req, res, next) {
    try {
      const booking = await bookingService.createBooking(req.user.id, req.body);
      return sendSuccess(res, 201, 'Tạo đơn đặt sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  return {
    createBooking,
  };
}

export const bookingController = createBookingController();
