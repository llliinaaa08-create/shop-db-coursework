import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import {
  ConflictError,
  InsufficientStockError,
  NotFoundError,
  ValidationError,
} from '../../src/errors';
import { createOrder } from '../../src/services/createOrder';
import {
  createClientWithAddress,
  createProduct,
  createWorker,
  truncateAll,
} from '../helpers/factories';

beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

async function scenario() {
  const { client, address } = await createClientWithAddress();
  const phone = await createProduct({ name: 'Phone', price: '1000.00', quantity: 5 });
  const mouse = await createProduct({ name: 'Mouse', price: '250.50', quantity: 3 });
  const order = (overrides: Record<string, unknown> = {}) => ({
    clientId: client.client_id,
    addressId: address.address_id,
    paymentMethod: 'by_card',
    items: [
      { productId: phone.product_id, quantity: 2 },
      { productId: mouse.product_id, quantity: 1 },
    ],
    ...overrides,
  });
  return { client, address, phone, mouse, order };
}

describe('createOrder (сценарій створення)', () => {
  it('створює замовлення з позиціями, платежем і правильною сумою зі знижкою', async () => {
    const { client, order } = await scenario();
    const created = await createOrder(order({ discount: 10 }));

    // (2 * 1000.00 + 250.50) = 2250.50; знижка 10% = 225.05; разом 2025.45
    expect(Number(created.order_price)).toBe(2025.45);
    expect(created.status).toBe('confirmed');
    expect(created.discount).toBe(10);
    expect(created.version).toBe(0);
    expect(created.order_item).toHaveLength(2);
    expect(created.address.client.client_id).toBe(client.client_id);

    expect(created.payment).toHaveLength(1);
    expect(created.payment[0].payment_status).toBe('not_paid');
    expect(created.payment[0].payment_method).toBe('by_card');
    expect(Number(created.payment[0].price)).toBe(2025.45);
  });

  it('списує залишки товарів зі складу', async () => {
    const { phone, mouse, order } = await scenario();
    await createOrder(order());

    expect((await prisma.product.findUniqueOrThrow({ where: { product_id: phone.product_id } })).quantity).toBe(3);
    expect((await prisma.product.findUniqueOrThrow({ where: { product_id: mouse.product_id } })).quantity).toBe(2);
  });

  it('товар, що закінчився, отримує статус out_of_stock', async () => {
    const { mouse, order } = await scenario();
    await createOrder(order({ items: [{ productId: mouse.product_id, quantity: 3 }] }));

    const updated = await prisma.product.findUniqueOrThrow({ where: { product_id: mouse.product_id } });
    expect(updated.quantity).toBe(0);
    expect(updated.stock_status).toBe('out_of_stock');
  });

  it('фіксує ціну на момент покупки: зміна ціни в каталозі не впливає на позицію', async () => {
    const { phone, order } = await scenario();
    const created = await createOrder(order());

    await prisma.product.update({ where: { product_id: phone.product_id }, data: { price: '2000.00' } });

    const item = await prisma.order_item.findFirstOrThrow({
      where: { order_id: created.order_id, product_id: phone.product_id },
    });
    expect(Number(item.unit_price)).toBe(1000);
  });

  it('недостатньо товару: InsufficientStockError і повний відкат (жодних часткових змін)', async () => {
    const { phone, mouse, order } = await scenario();
    const request = order({
      items: [
        { productId: phone.product_id, quantity: 1 }, // достатньо
        { productId: mouse.product_id, quantity: 4 }, // на складі лише 3
      ],
    });

    const error = await createOrder(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InsufficientStockError);
    expect((error as InsufficientStockError).details).toEqual([
      { productId: mouse.product_id, productName: 'Mouse', requested: 4, available: 3 },
    ]);

    expect(await prisma.orders.count()).toBe(0);
    expect(await prisma.payment.count()).toBe(0);
    expect((await prisma.product.findUniqueOrThrow({ where: { product_id: phone.product_id } })).quantity).toBe(5);
  });

  it('неіснуючий товар: NotFoundError, замовлення не створюється', async () => {
    const { phone, order } = await scenario();
    const request = order({
      items: [
        { productId: phone.product_id, quantity: 1 },
        { productId: 999_999, quantity: 1 },
      ],
    });

    await expect(createOrder(request)).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.orders.count()).toBe(0);
  });

  it('адреса іншого клієнта: ValidationError', async () => {
    const { order } = await scenario();
    const other = await createClientWithAddress({ postalCode: '79000', city: 'Lviv' });

    await expect(createOrder(order({ addressId: other.address.address_id }))).rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.orders.count()).toBe(0);
  });

  it('деактивований клієнт не може оформити замовлення: ConflictError', async () => {
    const { client, order } = await scenario();
    await prisma.client.update({ where: { client_id: client.client_id }, data: { deleted_at: new Date() } });

    await expect(createOrder(order())).rejects.toBeInstanceOf(ConflictError);
  });

  it('товар зі статусом coming_soon замовити не можна: ConflictError', async () => {
    const { client, address } = await createClientWithAddress();
    const soon = await createProduct({ quantity: 0, stockStatus: 'coming_soon' });

    await expect(
      createOrder({
        clientId: client.client_id,
        addressId: address.address_id,
        paymentMethod: 'online',
        items: [{ productId: soon.product_id, quantity: 1 }],
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('менеджером може бути лише працівник із роллю manager', async () => {
    const { order } = await scenario();
    const courier = await createWorker('courier');
    const manager = await createWorker('manager');

    await expect(createOrder(order({ workerId: courier.worker_id }))).rejects.toBeInstanceOf(ValidationError);
    const created = await createOrder(order({ workerId: manager.worker_id }));
    expect(created.worker?.worker_id).toBe(manager.worker_id);
  });

  it('паралельні замовлення на останню одиницю товару: успішне лише одне (FOR UPDATE)', async () => {
    const { client, address } = await createClientWithAddress();
    const last = await createProduct({ quantity: 1, price: '500.00' });
    const request = {
      clientId: client.client_id,
      addressId: address.address_id,
      paymentMethod: 'by_card',
      items: [{ productId: last.product_id, quantity: 1 }],
    };

    const results = await Promise.allSettled([createOrder(request), createOrder(request)]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(InsufficientStockError);

    expect(await prisma.orders.count()).toBe(1);
    expect((await prisma.product.findUniqueOrThrow({ where: { product_id: last.product_id } })).quantity).toBe(0);
  });
});
