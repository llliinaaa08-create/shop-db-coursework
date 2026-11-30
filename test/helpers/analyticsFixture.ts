import { prisma } from '../../src/db';
import {
  createCarrier,
  createCategory,
  createClientWithAddress,
  createOrderDirect,
  createProduct,
  createWorker,
} from './factories';

/**
 * Невеликий набір даних, для якого очікувані результати легко порахувати вручну.
 *
 * Товари: Phone 10000 (Phones), Case 500 і Glass 300 (Accessories).
 * Замовлення:
 *   O1 2026-01-10 X delivered   Phone x1 + Case x1                 = 10500
 *   O2 2026-01-20 Y delivered   Phone x1, знижка 10%               =  9000
 *   O3 2026-02-05 X delivered   Case x2 + Glass x1                 =  1300
 *   O4 2026-02-15 Y cancelled   Phone x1                           (не враховується)
 *   O5 2026-02-20 Z refunded    Case x1                            (не враховується)
 *   O6 2026-03-03 Y confirmed   Case x1 + Glass x1                 =   800
 *   O7 2026-03-20 X delivered   Phone x1                           = 10000
 */
export async function seedAnalyticsFixture() {
  const phones = await createCategory('Phones');
  const accessories = await createCategory('Accessories');
  const phone = await createProduct({ name: 'Phone', price: '10000.00', categoryId: phones.category_id });
  const kase = await createProduct({ name: 'Case', price: '500.00', categoryId: accessories.category_id });
  const glass = await createProduct({ name: 'Glass', price: '300.00', categoryId: accessories.category_id });
  const x = await createClientWithAddress();
  const y = await createClientWithAddress({ postalCode: '79000', city: 'Lviv' });
  const z = await createClientWithAddress({ postalCode: '65000', city: 'Odessa' });

  const item = (p: { product_id: number }, quantity: number, unitPrice: number) => ({
    productId: p.product_id,
    quantity,
    unitPrice,
  });

  const o1 = await createOrderDirect({ addressId: x.address.address_id, status: 'delivered', date: '2026-01-10', items: [item(phone, 1, 10000), item(kase, 1, 500)] });
  await createOrderDirect({ addressId: y.address.address_id, status: 'delivered', date: '2026-01-20', discount: 10, items: [item(phone, 1, 10000)] });
  const o3 = await createOrderDirect({ addressId: x.address.address_id, status: 'delivered', date: '2026-02-05', items: [item(kase, 2, 500), item(glass, 1, 300)] });
  const o4 = await createOrderDirect({ addressId: y.address.address_id, status: 'cancelled', date: '2026-02-15', items: [item(phone, 1, 10000)] });
  await createOrderDirect({ addressId: z.address.address_id, status: 'refunded', date: '2026-02-20', items: [item(kase, 1, 500)] });
  const o6 = await createOrderDirect({ addressId: y.address.address_id, status: 'confirmed', date: '2026-03-03', items: [item(kase, 1, 500), item(glass, 1, 300)] });
  await createOrderDirect({ addressId: x.address.address_id, status: 'delivered', date: '2026-03-20', items: [item(phone, 1, 10000)] });

  // відправлення кур'єрів
  const carrier1 = await createCarrier();
  const carrier2 = await createCarrier();
  const k1 = await createWorker('courier');
  const k2 = await createWorker('courier');
  const ship = (orderId: number, courierId: number, carrierId: number, status: string, date?: string) =>
    prisma.shipment.create({
      data: {
        order_id: orderId,
        worker_id: courierId,
        carrier_id: carrierId,
        shipment_status: status,
        shipping_date: date ? new Date(date) : null,
      },
    });
  await ship(o1.order_id, k1.worker_id, carrier1.carrier_id, 'delivered', '2026-01-11'); // 1 день
  await ship(o1.order_id, k1.worker_id, carrier1.carrier_id, 'delivered', '2026-01-12'); // 2 дні
  await ship(o3.order_id, k1.worker_id, carrier1.carrier_id, 'shipped', '2026-02-06'); // 1 день
  await ship(o6.order_id, k2.worker_id, carrier1.carrier_id, 'processing');
  await ship(o4.order_id, k2.worker_id, carrier2.carrier_id, 'cancelled');

  return { x, y, z, k1, k2 };
}
