import { Router } from 'express';
import { listActiveClients } from '../repositories/clientRepository';
import { listShipments } from '../repositories/shipmentRepository';
import { courierPerformance } from '../repositories/analytics/courierPerformance';
import { customerLifetimeValue } from '../repositories/analytics/customerLifetimeValue';
import { frequentlyBoughtTogether } from '../repositories/analytics/frequentlyBoughtTogether';
import { changeProductPrice } from '../services/changeProductPrice';
import { deactivateClient } from '../services/deactivateClient';
import { registerClient } from '../services/registerClient';
import { parseId } from '../validators';

/** Маршрути клієнтів, цін, відправлень та аналітики клієнтів і доставки. */
export const clientsRouter = Router();

clientsRouter.post('/clients', async (req, res) => {
  res.status(201).json(await registerClient(req.body));
});

clientsRouter.get('/clients', async (req, res) => {
  res.json(await listActiveClients(req.query));
});

clientsRouter.delete('/clients/:id', async (req, res) => {
  res.json(await deactivateClient(parseId(req.params.id, 'id')));
});

clientsRouter.patch('/products/:id/price', async (req, res) => {
  const body = req.body ?? {};
  res.json(
    await changeProductPrice({
      productId: req.params.id,
      newPrice: body.price,
      workerId: body.workerId,
    }),
  );
});

clientsRouter.get('/shipments', async (req, res) => {
  res.json(await listShipments(req.query));
});

clientsRouter.get('/analytics/customers', async (req, res) => {
  res.json(await customerLifetimeValue(req.query.vipThreshold, req.query.regularThreshold));
});

clientsRouter.get('/analytics/couriers', async (req, res) => {
  res.json(await courierPerformance(req.query.minShipments));
});

clientsRouter.get('/analytics/product-pairs', async (req, res) => {
  res.json(await frequentlyBoughtTogether(req.query.minPairs));
});
