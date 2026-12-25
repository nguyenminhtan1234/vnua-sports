import net from 'node:net';
import { Router } from 'express';
import { createAuthRouter } from './auth.routes.js';
import { createBookingRouter } from './booking.routes.js';
import { createScheduleRouter } from './schedule.routes.js';
import { createPricingRouter } from './pricing.routes.js';
import { createStatsRouter } from './stats.routes.js';
import { createFieldRouter } from './field.routes.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { query } from '../config/db.js';

function checkTcpService(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, host);
  });
}

async function defaultHealthCheck() {
  const checks = {
    api: 'up',
    database: 'not_configured',
    redis: 'not_configured',
  };

  if (process.env.DATABASE_URL) {
    try {
      await Promise.race([
        query('SELECT 1 AS ok'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1200)),
      ]);
      checks.database = 'up';
    } catch {
      checks.database = 'down';
    }
  }

  if (process.env.REDIS_URL) {
    try {
      const redisUrl = new URL(process.env.REDIS_URL);
      const host = redisUrl.hostname || '127.0.0.1';
      const port = Number(redisUrl.port || 6379);
      const ok = await checkTcpService(host, port, 800);
      checks.redis = ok ? 'up' : 'down';
    } catch {
      checks.redis = 'down';
    }
  }

  return checks;
}

export function createApiRouter({
  authService,
  bookingService,
  scheduleService,
  pricingService,
  statsService,
  fieldService,
  healthCheck,
} = {}) {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const checks = healthCheck
      ? await healthCheck()
      : process.env.NODE_ENV === 'test'
        ? { api: 'up', database: 'skipped', redis: 'skipped' }
        : await defaultHealthCheck();

    const isDegraded = checks.database === 'down' || checks.redis === 'down';

    return sendSuccess(
      res,
      200,
      isDegraded ? 'VNUA Sports API is running (degraded)' : 'VNUA Sports API is running',
      {
        status: isDegraded ? 'degraded' : 'ok',
        service: 'vnua-sports-backend',
        timestamp: new Date().toISOString(),
        checks,
      }
    );
  });

  router.use('/auth', createAuthRouter(authService));
  router.use('/bookings', createBookingRouter(bookingService));
  router.use('/schedule', createScheduleRouter(scheduleService));
  router.use('/pricing', createPricingRouter(pricingService));
  router.use('/fields', createFieldRouter(fieldService));
  router.use('/owner', createStatsRouter(statsService));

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
