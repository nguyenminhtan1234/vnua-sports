import { Router } from 'express';
import { createFieldController } from '../controllers/field.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';

export function createFieldRouter(fieldService) {
  const router = Router();
  const controller = createFieldController(fieldService);

  router.get('/', controller.listFields);
  router.get('/schedule', controller.getScheduleMatrix);
  router.patch('/:id', authenticate, authorize('OWNER'), controller.updateField);
  router.patch('/:id/maintenance', authenticate, authorize('OWNER'), controller.toggleMaintenance);
  router.put('/:id/rates', authenticate, authorize('OWNER'), controller.updateFieldRates);

  return router;
}

export default createFieldRouter();
