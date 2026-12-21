import { Router } from 'express';
import { createAuthRouter } from './auth.routes.js';
import { createBookingRouter } from './booking.routes.js';
import { createScheduleRouter } from './schedule.routes.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { sendSuccess } from '../utils/apiResponse.js';

export function createApiRouter({ authService, bookingService, scheduleService } = {}) {
  const router = Router();

  router.get('/health', (_req, res) => {
    return sendSuccess(res, 200, 'VNUA Sports API is running');
  });

  router.use('/auth', createAuthRouter(authService));
  router.use('/bookings', createBookingRouter(bookingService));
  router.use('/schedule', createScheduleRouter(scheduleService));

  // Tuyến quản trị nhân viên: chỉ STAFF và OWNER
  router.get('/staff/access-check', authenticate, authorize('STAFF', 'OWNER'), (req, res) => {
    return sendSuccess(res, 200, 'Truy cập quyền nhân viên hợp lệ', { role: req.user.role });
  });

  // Tuyến quản trị chủ sân: chỉ OWNER
  router.get('/owner/access-check', authenticate, authorize('OWNER'), (req, res) => {
    return sendSuccess(res, 200, 'Truy cập quyền chủ sân hợp lệ', { role: req.user.role });
  });

  return router;
}
