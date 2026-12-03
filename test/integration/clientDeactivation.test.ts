import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { ConflictError, NotFoundError } from '../../src/errors';
import { listActiveClients } from '../../src/repositories/clientRepository';
import { customerLifetimeValue } from '../../src/repositories/analytics/customerLifetimeValue';
import { deactivateClient } from '../../src/services/deactivateClient';
import { createClientWithAddress, createOrderDirect, createProduct, truncateAll } from '../helpers/factories';

beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

describe('deactivateClient (сценарій м\'якого видалення)', () => {
  it('проставляє deleted_at, але рядок залишається в таблиці', async () => {
    const { client } = await createClientWithAddress();

    const result = await deactivateClient(client.client_id);

    expect(result.deleted_at).toBeInstanceOf(Date);
    const stored = await prisma.client.findUnique({ where: { client_id: client.client_id } });
    expect(stored).not.toBeNull();
    expect(stored?.deleted_at).not.toBeNull();
  });

  it('деактивований клієнт зникає зі списку активних, але не з бази', async () => {
    const { client } = await createClientWithAddress();
    await createClientWithAddress({ postalCode: '79000', city: 'Lviv' });

    await deactivateClient(client.client_id);

    const active = await listActiveClients();
    expect(active.total).toBe(1);
    expect(active.items.map((c) => c.client_id)).not.toContain(client.client_id);
    expect(await prisma.client.count()).toBe(2);
  });

  it('історія замовлень зберігається і враховується в аналітиці', async () => {
    const { client, address } = await createClientWithAddress();
    const product = await createProduct({ price: '500.00' });
    await createOrderDirect({
      addressId: address.address_id,
      status: 'delivered',
      items: [{ productId: product.product_id, quantity: 2, unitPrice: 500 }],
    });

    await deactivateClient(client.client_id);

    const rows = await customerLifetimeValue();
    expect(rows).toHaveLength(1);
    expect(rows[0].client_id).toBe(client.client_id);
    expect(rows[0].is_deactivated).toBe(true);
    expect(rows[0].total_spent).toBeCloseTo(1000, 2);
  });

  it('клієнта з незавершеним замовленням деактивувати не можна: ConflictError', async () => {
    const { client, address } = await createClientWithAddress();
    const product = await createProduct();
    await createOrderDirect({
      addressId: address.address_id,
      status: 'processing',
      items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }],
    });

    await expect(deactivateClient(client.client_id)).rejects.toBeInstanceOf(ConflictError);
    const stored = await prisma.client.findUniqueOrThrow({ where: { client_id: client.client_id } });
    expect(stored.deleted_at).toBeNull();
  });

  it('завершені та скасовані замовлення деактивації не заважають', async () => {
    const { client, address } = await createClientWithAddress();
    const product = await createProduct();
    for (const status of ['delivered', 'cancelled', 'refunded'] as const) {
      await createOrderDirect({
        addressId: address.address_id,
        status,
        items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }],
      });
    }

    const result = await deactivateClient(client.client_id);
    expect(result.deleted_at).not.toBeNull();
  });

  it('повторна деактивація: ConflictError; неіснуючий клієнт: NotFoundError', async () => {
    const { client } = await createClientWithAddress();
    await deactivateClient(client.client_id);

    await expect(deactivateClient(client.client_id)).rejects.toBeInstanceOf(ConflictError);
    await expect(deactivateClient(987_654)).rejects.toBeInstanceOf(NotFoundError);
  });
});
