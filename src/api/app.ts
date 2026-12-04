import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../db';
import { AppError } from '../errors';
import { clientsRouter } from './clientsRoutes';
import { ordersRouter } from './ordersRoutes';

export function createApp() {
  const app = express();
  app.use(express.json());

  app.get('/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok' });
  });

  app.use(ordersRouter);
  app.use(clientsRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Маршрут не знайдено' } });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Некоректний JSON у тілі запиту' } });
      return;
    }
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Внутрішня помилка сервера' } });
  });

  return app;
}
