import { Router } from 'express';
import { createFieldController } from '../controllers/field.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';

export function createFieldRouter(fieldService) {
  const router = Router();
  const controller = createFieldController(fieldService);

  router.get('/', controller.listFields);
  router.post('/', authenticate, authorize('OWNER'), controller.createField);
  router.patch('/:id', authenticate, authorize('OWNER'), controller.updateField);
  router.patch('/:id/maintenance', authenticate, authorize('OWNER'), controller.toggleMaintenance);

  return router;
}

export default createFieldRouter();
