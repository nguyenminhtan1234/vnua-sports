import { Router } from 'express';
import { createStatsController } from '../controllers/stats.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';

export function createStatsRouter(statsService) {
  const router = Router();
  const controller = createStatsController(statsService);

  router.get('/stats', authenticate, authorize('STAFF', 'OWNER'), controller.getStats);

  return router;
}

export default createStatsRouter();
