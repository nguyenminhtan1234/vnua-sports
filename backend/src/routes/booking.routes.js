import { Router } from 'express';
import { createBookingController } from '../controllers/booking.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { rejectSensitivePaymentFields } from '../middlewares/paymentSafety.middleware.js';

export function createBookingRouter(bookingService) {
  const router = Router();
  const controller = createBookingController(bookingService);

  router.use(rejectSensitivePaymentFields);

  router.get('/', authenticate, authorize('OWNER'), controller.listBookings);
  router.get('/my', authenticate, controller.getMyBookings);
  router.post('/quote', controller.quoteBooking);
  router.post('/', authenticate, controller.createBooking);

  router.get('/:code', authenticate, controller.getBookingByCode);
  router.post('/:code/confirm-qr', authenticate, authorize('OWNER'), controller.confirmQrPayment);
  router.post('/:code/simulate-qr', authenticate, controller.simulateQrPayment);
  router.patch('/:code/confirm', authenticate, authorize('OWNER'), controller.confirmBooking);
  router.patch('/:code/deposit', authenticate, authorize('OWNER'), controller.recordDeposit);
  router.patch('/:code/check-in', authenticate, authorize('OWNER'), controller.checkInBooking);
  router.put('/:code/extras', authenticate, authorize('OWNER'), controller.updateOnsiteExtras);
  router.patch('/:code/check-out', authenticate, authorize('OWNER'), controller.checkOutBooking);
  router.patch('/:code/collect-payment', authenticate, authorize('OWNER'), controller.collectPayment);
  router.post('/:code/cancel', authenticate, controller.cancelBooking);

  return router;
}
