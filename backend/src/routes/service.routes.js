import { Router } from 'express';
import { createServiceController } from '../controllers/service.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';

export function createServiceRouter(serviceService) {
  const router = Router();
  const controller = createServiceController(serviceService);

  router.get(
    '/',
    (req, res, next) => {
      if (req.query?.includeInactive === 'true') {
        return authenticate(req, res, (err) => {
          if (err) return next(err);
          return authorize('OWNER')(req, res, next);
        });
      }
      return next();
    },
    controller.listServices
  );
  router.post('/', authenticate, authorize('OWNER'), controller.createService);
  router.patch('/:id', authenticate, authorize('OWNER'), controller.updateService);

  return router;
}

export default createServiceRouter();
