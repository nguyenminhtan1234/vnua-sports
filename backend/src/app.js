import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { createApiRouter } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_FRONTEND_DIR = path.resolve(__dirname, '../../frontend');
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:5500',
  'http://localhost:64444',
  'http://localhost',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5500',
  'http://127.0.0.1:64444',
  'http://127.0.0.1',
];

/**
 * Chuẩn hóa chuỗi origin về dạng `scheme://host[:port]` (loại bỏ path/query/hash như `/pages/auth#login`).
 */
export function normalizeOrigin(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return null;
  if (trimmed === '*') return '*';

  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export function parseAllowedOrigins(rawOrigins = process.env.CORS_ORIGIN) {
  if (!rawOrigins || !String(rawOrigins).trim()) {
    return [...DEFAULT_ALLOWED_ORIGINS];
  }

  const parsed = String(rawOrigins)
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);

  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...DEFAULT_ALLOWED_ORIGINS];
}

export function createApp({
  authService,
  bookingService,
  scheduleService,
  pricingService,
  statsService,
  fieldService,
  serviceService,
  healthCheck,
} = {}) {
  const app = express();
  const allowedOrigins = parseAllowedOrigins();
  const allowAllOrigins = allowedOrigins.includes('*');

  app.use(
    cors({
      origin(origin, callback) {
        // Cho phép request cùng origin, curl, healthcheck nội bộ không gửi Origin header.
        if (!origin) return callback(null, true);
        if (allowAllOrigins) return callback(null, true);

        const normalized = normalizeOrigin(origin);
        if (normalized && allowedOrigins.includes(normalized)) {
          return callback(null, true);
        }

        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json());

  app.use('/api', createApiRouter({ authService, bookingService, scheduleService, pricingService, statsService, fieldService, serviceService, healthCheck }));

  // Phục vụ trực tiếp Frontend trên cùng 1 cổng khi chạy Express đơn lẻ (go-live 1 tiến trình).
  const serveStatic = process.env.SERVE_FRONTEND !== 'false';
  const frontendDir = process.env.FRONTEND_DIR
    ? path.resolve(process.env.FRONTEND_DIR)
    : DEFAULT_FRONTEND_DIR;

  if (serveStatic && fs.existsSync(frontendDir)) {
    app.use(express.static(frontendDir, { index: 'index.html', extensions: ['html'] }));

    app.get('/', (_req, res) => {
      return res.sendFile(path.join(frontendDir, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
