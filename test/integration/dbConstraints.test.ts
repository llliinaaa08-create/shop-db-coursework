import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { DuplicateError, ValidationError } from '../../src/errors';
import { mapPrismaError } from '../../src/prismaErrors';
import {
  createCategory,
  createClientWithAddress,
  createOrderDirect,
  createProduct,
  truncateAll,
} from '../helpers/factories';

// Перевірка обмежень бази даних при прямому записі через Prisma
beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

describe('CHECK-обмеження', () => {
  it('client.email має відповідати формату', async () => {
    await expect(
      prisma.client.create({ data: { client_name: 'A', last_name: 'B', email: 'not-an-email' } }),
    ).rejects.toThrow();
  });

  it('product: ціна > 0, кількість >= 0', async () => {
    const category = await createCategory();
    const base = { product_name: 'X', description: 'd', stock_status: 'in_stock' as const, category_id: category.category_id };

    await expect(prisma.product.create({ data: { ...base, price: '0', quantity: 1 } })).rejects.toThrow();
    await expect(prisma.product.create({ data: { ...base, price: '10', quantity: -1 } })).rejects.toThrow();
  });

  it('product: статус out_of_stock можливий лише при quantity = 0', async () => {
    const category = await createCategory();
    await expect(
      prisma.product.create({
        data: { product_name: 'X', description: 'd', price: '10', quantity: 5, stock_status: 'out_of_stock', category_id: category.category_id },
      }),
    ).rejects.toThrow();
  });

  it('orders.discount в межах 0..100', async () => {
    const { address } = await createClientWithAddress();
    await expect(
      prisma.orders.create({ data: { address_id: address.address_id, order_price: '10', discount: 150 } }),
    ).rejects.toThrow();
  });

  it('order_item: кількість і ціна на момент покупки мають бути додатними', async () => {
    const { address } = await createClientWithAddress();
    const product = await createProduct();
    const order = await createOrderDirect({ addressId: address.address_id, items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }] });
    const other = await createProduct();

    await expect(
      prisma.order_item.create({ data: { order_id: order.order_id, product_id: other.product_id, quantity: 0, unit_price: '10' } }),
    ).rejects.toThrow();
    await expect(
      prisma.order_item.create({ data: { order_id: order.order_id, product_id: other.product_id, quantity: 1, unit_price: '0' } }),
    ).rejects.toThrow();
  });

  it('review.rating лише від 1 до 5', async () => {
    const { client } = await createClientWithAddress();
    const product = await createProduct();
    await expect(
      prisma.review.create({ data: { rating: 10, product_id: product.product_id, client_id: client.client_id } }),
    ).rejects.toThrow();
  });

  it('shipment зі статусом shipped/delivered мусить мати дату відправки', async () => {
    const { address } = await createClientWithAddress();
    const product = await createProduct();
    const order = await createOrderDirect({ addressId: address.address_id, items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }] });

    await expect(
      prisma.shipment.create({ data: { order_id: order.order_id, shipment_status: 'shipped' } }),
    ).rejects.toThrow();
    await expect(
      prisma.shipment.create({ data: { order_id: order.order_id, shipment_status: 'teleported' } }),
    ).rejects.toThrow();
  });
});

describe('UNIQUE-обмеження', () => {
  it('email клієнта унікальний (і мапиться на DuplicateError)', async () => {
    await createClientWithAddress({ email: 'same@example.com' });

    const error = await prisma.client
      .create({ data: { client_name: 'A', last_name: 'B', email: 'same@example.com' } })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(mapPrismaError(error)).toBeInstanceOf(DuplicateError);
  });

  it('клієнт може залишити лише один відгук на товар', async () => {
    const { client } = await createClientWithAddress();
    const product = await createProduct();
    const review = { rating: 5, product_id: product.product_id, client_id: client.client_id };

    await prisma.review.create({ data: review });
    await expect(prisma.review.create({ data: { ...review, rating: 4 } })).rejects.toThrow();
  });

  it('позиція замовлення: один товар не може повторюватися в замовленні', async () => {
    const { address } = await createClientWithAddress();
    const product = await createProduct();
    const order = await createOrderDirect({ addressId: address.address_id, items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }] });

    await expect(
      prisma.order_item.create({ data: { order_id: order.order_id, product_id: product.product_id, quantity: 2, unit_price: '100' } }),
    ).rejects.toThrow();
  });
});

describe('зовнішні ключі та каскади', () => {
  it('адреса з неіснуючим postal_location відхиляється (мапиться на ValidationError)', async () => {
    const { client } = await createClientWithAddress();
    const error = await prisma.address
      .create({ data: { street: 'X', location_id: 999_999, client_id: client.client_id } })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(mapPrismaError(error)).toBeInstanceOf(ValidationError);
  });

  it('видалення замовлення каскадно видаляє його позиції', async () => {
    const { address } = await createClientWithAddress();
    const product = await createProduct();
    const order = await createOrderDirect({ addressId: address.address_id, items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }] });
    expect(await prisma.order_item.count()).toBe(1);

    await prisma.orders.delete({ where: { order_id: order.order_id } });

    expect(await prisma.order_item.count()).toBe(0);
  });

  it('замовлення з платежем видалити напряму не можна (ON DELETE RESTRICT)', async () => {
    const { address } = await createClientWithAddress();
    const product = await createProduct();
    const order = await createOrderDirect({
      addressId: address.address_id,
      items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }],
      payment: { method: 'by_card', status: 'not_paid' },
    });

    await expect(prisma.orders.delete({ where: { order_id: order.order_id } })).rejects.toThrow();
    expect(await prisma.orders.count()).toBe(1);
  });

  it('товар, що є в замовленні, видалити не можна (ON DELETE RESTRICT)', async () => {
    const { address } = await createClientWithAddress();
    const product = await createProduct();
    await createOrderDirect({ addressId: address.address_id, items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }] });

    await expect(prisma.product.delete({ where: { product_id: product.product_id } })).rejects.toThrow();
  });

  it('видалення товару каскадно видаляє його відгуки та історію цін', async () => {
    const { client } = await createClientWithAddress();
    const product = await createProduct();
    await prisma.review.create({ data: { rating: 4, product_id: product.product_id, client_id: client.client_id } });
    await prisma.product_price_history.create({ data: { product_id: product.product_id, old_price: '100', new_price: '120' } });

    await prisma.product.delete({ where: { product_id: product.product_id } });

    expect(await prisma.review.count()).toBe(0);
    expect(await prisma.product_price_history.count()).toBe(0);
  });
});

describe('індекси', () => {
  it('усі індекси зі стратегії docs/schema.md створено', async () => {
    const rows = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `;
    const names = rows.map((r) => r.indexname);

    for (const expected of [
      'idx_orders_status_order_date',
      'idx_orders_address_id',
      'idx_order_item_product_id',
      'idx_product_category_id',
      'idx_address_client_id',
      'idx_payment_order_id',
      'idx_shipment_order_id',
      'idx_shipment_worker_status',
      'idx_price_history_product',
      'idx_client_active_created',
      'client_email_key',
      'uq_postal_location',
      'unique_order_item',
    ]) {
      expect(names, expected).toContain(expected);
    }
  });
});
