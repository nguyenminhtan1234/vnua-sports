import { Router } from 'express';
import { createScheduleService } from '../services/schedule.service.js';
import { createScheduleController } from '../controllers/schedule.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';

export function createScheduleRouter(scheduleService = createScheduleService()) {
  const router = Router();
  const controller = createScheduleController(scheduleService);

  router.get('/', controller.getSchedule);
  router.post('/slots/lock', authenticate, controller.lockSlot);
  router.post('/slots/unlock', authenticate, controller.unlockSlot);
  router.post('/slots/book', authenticate, controller.bookSlot);
  router.post('/slots/cancel', authenticate, controller.cancelBooking);

  return router;
}
