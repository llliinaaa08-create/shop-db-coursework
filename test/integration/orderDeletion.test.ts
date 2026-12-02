import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { ConflictError, NotFoundError } from '../../src/errors';
import { changeOrderStatus } from '../../src/services/changeOrderStatus';
import { createOrder } from '../../src/services/createOrder';
import { deleteCancelledOrder } from '../../src/services/deleteOrder';
import { createClientWithAddress, createProduct, truncateAll } from '../helpers/factories';

beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

async function scenario() {
  const { client, address } = await createClientWithAddress();
  const phone = await createProduct({ price: '1000.00', quantity: 5 });
  const mouse = await createProduct({ price: '250.00', quantity: 5 });
  const order = await createOrder({
    clientId: client.client_id,
    addressId: address.address_id,
    paymentMethod: 'by_card',
    items: [
      { productId: phone.product_id, quantity: 2 },
      { productId: mouse.product_id, quantity: 1 },
    ],
  });
  return { phone, mouse, order };
}

describe('deleteCancelledOrder (сценарій жорсткого видалення)', () => {
  it('видаляє скасоване замовлення разом із позиціями, платежами та відправленнями', async () => {
    const { phone, order } = await scenario();
    await prisma.shipment.create({ data: { order_id: order.order_id, shipment_status: 'processing' } });
    await changeOrderStatus({ orderId: order.order_id, newStatus: 'cancelled' });

    const result = await deleteCancelledOrder(order.order_id);

    expect(result.deleted).toEqual({ orderItems: 2, payments: 1, shipments: 1 });
    expect(await prisma.orders.count()).toBe(0);
    expect(await prisma.order_item.count()).toBe(0); 
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.shipment.count()).toBe(0);

    // товари залишаються в каталозі, а склад відновлено під час скасування
    expect((await prisma.product.findUniqueOrThrow({ where: { product_id: phone.product_id } })).quantity).toBe(5);
  });

  it('не видаляє замовлення, яке не скасоване: ConflictError', async () => {
    const { order } = await scenario();

    await expect(deleteCancelledOrder(order.order_id)).rejects.toBeInstanceOf(ConflictError);
    expect(await prisma.orders.count()).toBe(1);
    expect(await prisma.order_item.count()).toBe(2);
  });

  it('не видаляє замовлення з оплаченим платежем: ConflictError, нічого не втрачається', async () => {
    const { order } = await scenario();
    await prisma.payment.updateMany({ where: { order_id: order.order_id }, data: { payment_status: 'paid' } });
    await changeOrderStatus({ orderId: order.order_id, newStatus: 'cancelled' });

    await expect(deleteCancelledOrder(order.order_id)).rejects.toBeInstanceOf(ConflictError);
    expect(await prisma.orders.count()).toBe(1);
    expect(await prisma.payment.count()).toBe(1);
  });

  it('неіснуюче замовлення: NotFoundError', async () => {
    await expect(deleteCancelledOrder(424_242)).rejects.toBeInstanceOf(NotFoundError);
  });
});
