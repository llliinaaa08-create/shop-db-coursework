import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { ValidationError } from '../../src/errors';
import { listActiveClients } from '../../src/repositories/clientRepository';
import { listShipments } from '../../src/repositories/shipmentRepository';
import {
  createCarrier,
  createClientWithAddress,
  createOrderDirect,
  createProduct,
  createWorker,
  truncateAll,
} from '../helpers/factories';

beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

describe('listActiveClients (простий SELECT)', () => {
  it('виключає деактивованих, фільтрує за датою реєстрації та пошуком', async () => {
    await createClientWithAddress({ lastName: 'Old', createdAt: new Date('2026-01-01T00:00:00Z') });
    await createClientWithAddress({ lastName: 'Fresh', createdAt: new Date('2026-06-01T00:00:00Z') });
    await createClientWithAddress({ lastName: 'Gone', createdAt: new Date('2026-06-02T00:00:00Z'), deletedAt: new Date() });

    const all = await listActiveClients();
    expect(all.total).toBe(2);
    expect(all.items.map((c) => c.last_name)).toEqual(['Fresh', 'Old']); // новіші першими

    const recent = await listActiveClients({ createdAfter: '2026-03-01' });
    expect(recent.items.map((c) => c.last_name)).toEqual(['Fresh']);

    const searched = await listActiveClients({ search: 'OLD' });
    expect(searched.items.map((c) => c.last_name)).toEqual(['Old']);
  });

  it('пагінація та перевірка формату дати', async () => {
    for (let i = 0; i < 3; i++) {
      await createClientWithAddress({ createdAt: new Date(`2026-0${i + 1}-01T00:00:00Z`) });
    }
    const page = await listActiveClients({ page: 2, pageSize: 2 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(3);
    await expect(listActiveClients({ createdAfter: 'yesterday-ish' })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('listShipments (простий SELECT з фільтром по зв\'язаній таблиці)', () => {
  async function shipments() {
    const { address } = await createClientWithAddress();
    const product = await createProduct();
    const order = await createOrderDirect({ addressId: address.address_id, items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }] });
    const novaPoshta = await createCarrier('Нова Пошта');
    const meest = await createCarrier('Meest');
    const courier1 = await createWorker('courier');
    const courier2 = await createWorker('courier');

    const s1 = await prisma.shipment.create({ data: { order_id: order.order_id, carrier_id: novaPoshta.carrier_id, worker_id: courier1.worker_id, shipment_status: 'delivered', shipping_date: new Date('2026-03-02') } });
    const s2 = await prisma.shipment.create({ data: { order_id: order.order_id, carrier_id: meest.carrier_id, worker_id: courier2.worker_id, shipment_status: 'shipped', shipping_date: new Date('2026-03-05') } });
    const s3 = await prisma.shipment.create({ data: { order_id: order.order_id, carrier_id: novaPoshta.carrier_id, worker_id: courier2.worker_id, shipment_status: 'processing' } });
    return { s1, s2, s3, courier1, courier2 };
  }

  it('сортує за датою відправки від нових до старих, відправлення без дати — в кінці', async () => {
    const { s1, s2, s3 } = await shipments();
    const result = await listShipments();
    expect(result.items.map((s) => s.shipment_id)).toEqual([s2.shipment_id, s1.shipment_id, s3.shipment_id]);
  });

  it('фільтрує за статусом та назвою перевізника', async () => {
    const { s1 } = await shipments();
    const result = await listShipments({ status: 'delivered', carrier: 'Нова Пошта' });
    expect(result.total).toBe(1);
    expect(result.items[0].shipment_id).toBe(s1.shipment_id);
    expect(result.items[0].carrier?.carrier_name).toBe('Нова Пошта');
  });

  it('фільтрує за кур\'єром', async () => {
    const { courier2 } = await shipments();
    const result = await listShipments({ courierId: courier2.worker_id });
    expect(result.total).toBe(2);
    expect(result.items.every((s) => s.worker?.worker_id === courier2.worker_id)).toBe(true);
  });
});
