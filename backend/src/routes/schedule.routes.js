import { Router } from 'express';
import { createScheduleService } from '../services/schedule.service.js';
import { createScheduleController } from '../controllers/schedule.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';

export function createScheduleRouter(fieldService) {
  const router = Router();
  const controller = createScheduleController(createScheduleService(fieldService));
  router.get('/', controller.getSchedule);
  router.post(['/slots/lock', '/slots/unlock', '/slots/book', '/slots/cancel'], authenticate, controller.retiredAction);
  return router;
}
