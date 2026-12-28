import { Router } from 'express';
import { createScheduleService } from '../services/schedule.service.js';
import { createScheduleController } from '../controllers/schedule.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';
import { rejectSensitivePaymentFields } from '../middlewares/paymentSafety.middleware.js';

export function createScheduleRouter(fieldService, bookingService) {
  const router = Router();
  const controller = createScheduleController(createScheduleService(fieldService, bookingService));

  router.get('/', controller.getSchedule);
  router.post('/slots/lock', authenticate, rejectSensitivePaymentFields, controller.lockSlot);
  router.post('/slots/book', authenticate, rejectSensitivePaymentFields, controller.bookSlot);
  router.post('/slots/unlock', authenticate, rejectSensitivePaymentFields, controller.unlockSlot);
  router.post('/slots/cancel', authenticate, rejectSensitivePaymentFields, controller.cancelSlot);

  return router;
}
