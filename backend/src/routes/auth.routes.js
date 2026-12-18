import { Router } from 'express';
import { createAuthController } from '../controllers/auth.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';

export function createAuthRouter(authService) {
  const router = Router();
  const controller = createAuthController(authService);

  router.post('/register', controller.register);
  router.post('/login', controller.login);
  router.get('/me', authenticate, controller.getCurrentUser);

  return router;
}

export default createAuthRouter();
