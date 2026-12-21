import { Router } from 'express';
import { createBookingController } from '../controllers/booking.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';

export function createBookingRouter(bookingService) {
  const router = Router();
  const controller = createBookingController(bookingService);

  router.post('/', authenticate, controller.createBooking);

  return router;
}

export default createBookingRouter();
