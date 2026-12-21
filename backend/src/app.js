import express from 'express';
import cors from 'cors';
import { createApiRouter } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';

export function createApp({ authService, bookingService, scheduleService } = {}) {
  const app = express();

  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || '*',
      credentials: true,
    })
  );
  app.use(express.json());

  app.use('/api', createApiRouter({ authService, bookingService, scheduleService }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
