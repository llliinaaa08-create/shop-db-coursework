import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import {
  ConcurrentModificationError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../../src/errors';
import { changeOrderStatus } from '../../src/services/changeOrderStatus';
import { createOrder } from '../../src/services/createOrder';
import { createClientWithAddress, createProduct, createWorker, truncateAll } from '../helpers/factories';

beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

async function scenario(paymentMethod = 'by_card', quantity = 2, stock = 5) {
  const { client, address } = await createClientWithAddress();
  const manager = await createWorker('manager');
  const product = await createProduct({ price: '1000.00', quantity: stock });
  const order = await createOrder({
    clientId: client.client_id,
    addressId: address.address_id,
    paymentMethod,
    items: [{ productId: product.product_id, quantity }],
  });
  return { client, manager, product, order };
}

const stockOf = async (productId: number) =>
  prisma.product.findUniqueOrThrow({ where: { product_id: productId } });

describe('changeOrderStatus (сценарій оновлення)', () => {
  it('проходить повний життєвий цикл і змінює пов\'язані сутності', async () => {
    const { manager, order } = await scenario('by_cash_on_delivery');
    const shipment = await prisma.shipment.create({
      data: { order_id: order.order_id, shipment_status: 'processing' },
    });

    const processing = await changeOrderStatus({
      orderId: order.order_id,
      newStatus: 'processing',
      workerId: manager.worker_id,
    });
    expect(processing.status).toBe('processing');
    expect(processing.worker?.worker_id).toBe(manager.worker_id);
    expect(processing.version).toBe(1);

    const shipped = await changeOrderStatus({ orderId: order.order_id, newStatus: 'shipped' });
    expect(shipped.shipment[0].shipment_status).toBe('shipped');
    expect(shipped.shipment[0].shipping_date).not.toBeNull();

    const delivered = await changeOrderStatus({ orderId: order.order_id, newStatus: 'delivered' });
    expect(delivered.status).toBe('delivered');
    expect(delivered.version).toBe(3);
    expect(delivered.shipment[0].shipment_id).toBe(shipment.shipment_id);
    expect(delivered.shipment[0].shipment_status).toBe('delivered');
    // оплата при отриманні стає paid у момент доставки
    expect(delivered.payment[0].payment_status).toBe('paid');
  });

  it('платіж карткою не змінюється під час доставки', async () => {
    const { manager, order } = await scenario('by_card');
    await changeOrderStatus({ orderId: order.order_id, newStatus: 'processing', workerId: manager.worker_id });
    await changeOrderStatus({ orderId: order.order_id, newStatus: 'shipped' });
    const delivered = await changeOrderStatus({ orderId: order.order_id, newStatus: 'delivered' });

    expect(delivered.payment[0].payment_status).toBe('not_paid');
  });

  it('недопустимий перехід: InvalidTransitionError, дані не змінюються', async () => {
    const { order } = await scenario();

    await expect(changeOrderStatus({ orderId: order.order_id, newStatus: 'delivered' })).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );

    const unchanged = await prisma.orders.findUniqueOrThrow({ where: { order_id: order.order_id } });
    expect(unchanged.status).toBe('confirmed');
    expect(unchanged.version).toBe(0);
  });

  it('для processing потрібен менеджер', async () => {
    const { order } = await scenario();
    await expect(changeOrderStatus({ orderId: order.order_id, newStatus: 'processing' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect((await prisma.orders.findUniqueOrThrow({ where: { order_id: order.order_id } })).status).toBe('confirmed');
  });

  it('кур\'єр не може бути призначений менеджером замовлення', async () => {
    const { order } = await scenario();
    const courier = await createWorker('courier');

    await expect(
      changeOrderStatus({ orderId: order.order_id, newStatus: 'processing', workerId: courier.worker_id }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('скасування повертає товари на склад і скасовує відправлення', async () => {
    const { product, order } = await scenario('by_card', 2, 5);
    await prisma.shipment.create({ data: { order_id: order.order_id, shipment_status: 'processing' } });
    expect((await stockOf(product.product_id)).quantity).toBe(3);

    const cancelled = await changeOrderStatus({ orderId: order.order_id, newStatus: 'cancelled' });

    expect(cancelled.status).toBe('cancelled');
    expect((await stockOf(product.product_id)).quantity).toBe(5);
    expect(cancelled.shipment[0].shipment_status).toBe('cancelled');
  });

  it('скасування повертає товар зі статусу out_of_stock у in_stock', async () => {
    const { product, order } = await scenario('by_card', 5, 5);
    const soldOut = await stockOf(product.product_id);
    expect(soldOut.quantity).toBe(0);
    expect(soldOut.stock_status).toBe('out_of_stock');

    await changeOrderStatus({ orderId: order.order_id, newStatus: 'cancelled' });

    const restocked = await stockOf(product.product_id);
    expect(restocked.quantity).toBe(5);
    expect(restocked.stock_status).toBe('in_stock');
  });

  it('застаріла версія (expectedVersion): ConcurrentModificationError', async () => {
    const { manager, order } = await scenario();
    await changeOrderStatus({ orderId: order.order_id, newStatus: 'processing', workerId: manager.worker_id });

    await expect(
      changeOrderStatus({ orderId: order.order_id, newStatus: 'shipped', expectedVersion: 0 }),
    ).rejects.toBeInstanceOf(ConcurrentModificationError);

    expect((await prisma.orders.findUniqueOrThrow({ where: { order_id: order.order_id } })).status).toBe('processing');
  });

  it('актуальна версія (expectedVersion) приймається', async () => {
    const { manager, order } = await scenario();
    const result = await changeOrderStatus({
      orderId: order.order_id,
      newStatus: 'processing',
      workerId: manager.worker_id,
      expectedVersion: 0,
    });
    expect(result.version).toBe(1);
  });

  it('два паралельні оновлення: проходить рівно одне', async () => {
    const { manager, order } = await scenario();
    const attempt = () =>
      changeOrderStatus({ orderId: order.order_id, newStatus: 'processing', workerId: manager.worker_id });

    const results = await Promise.allSettled([attempt(), attempt()]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    // залежно від таймінгу: або виграш оптимістичного блокування, або вже побачений новий статус
    expect(
      rejected[0].reason instanceof ConcurrentModificationError || rejected[0].reason instanceof InvalidTransitionError,
    ).toBe(true);

    const final = await prisma.orders.findUniqueOrThrow({ where: { order_id: order.order_id } });
    expect(final.status).toBe('processing');
    expect(final.version).toBe(1);
  });

  it('неіснуюче замовлення: NotFoundError; невідомий статус: ValidationError', async () => {
    await expect(changeOrderStatus({ orderId: 12345, newStatus: 'processing' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(changeOrderStatus({ orderId: 1, newStatus: 'teleported' })).rejects.toBeInstanceOf(ValidationError);
  });
});
