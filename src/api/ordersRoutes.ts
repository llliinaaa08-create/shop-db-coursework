import { Router } from 'express';
import { listOrdersByStatus } from '../repositories/orderRepository';
import { listProducts } from '../repositories/productRepository';
import { monthlyRevenueTrend } from '../repositories/analytics/monthlyRevenueTrend';
import { revenueByCategoryMonth } from '../repositories/analytics/revenueByCategoryMonth';
import { topProductsPerCategory } from '../repositories/analytics/topProductsPerCategory';
import { changeOrderStatus } from '../services/changeOrderStatus';
import { createOrder } from '../services/createOrder';
import { deleteCancelledOrder } from '../services/deleteOrder';

/** Маршрути каталогу, замовлень та аналітики продажів. */
export const ordersRouter = Router();

ordersRouter.get('/products', async (req, res) => {
  res.json(await listProducts(req.query));
});

ordersRouter.post('/orders', async (req, res) => {
  res.status(201).json(await createOrder(req.body));
});

ordersRouter.get('/orders', async (req, res) => {
  res.json(await listOrdersByStatus(req.query));
});

ordersRouter.patch('/orders/:id/status', async (req, res) => {
  const body = req.body ?? {};
  res.json(
    await changeOrderStatus({
      orderId: req.params.id,
      newStatus: body.status,
      workerId: body.workerId,
      expectedVersion: body.expectedVersion,
    }),
  );
});

ordersRouter.delete('/orders/:id', async (req, res) => {
  res.json(await deleteCancelledOrder(req.params.id));
});

ordersRouter.get('/analytics/revenue-by-category', async (req, res) => {
  res.json(await revenueByCategoryMonth(req.query.minRevenue));
});

ordersRouter.get('/analytics/top-products', async (req, res) => {
  res.json(await topProductsPerCategory(req.query.topN));
});

ordersRouter.get('/analytics/monthly-trend', async (_req, res) => {
  res.json(await monthlyRevenueTrend());
});
