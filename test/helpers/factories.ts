import { prisma } from '../../src/db';
import { calculateOrderTotals, centsToDecimalString } from '../../src/pricing';

let counter = 0;
const next = () => ++counter;

/** Очищає всі таблиці. Відмовляється працювати, якщо це не тестова БД. */
export async function truncateAll() {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
  if (!db.endsWith('_test')) {
    throw new Error(`Відмова: тести дозволено запускати лише на БД *_test, а підключено до "${db}"`);
  }
  await prisma.$executeRaw`
    TRUNCATE TABLE product_price_history, review, shipment, payment, order_item, orders, product,
                   category, worker, carrier, address, postal_location, client
    RESTART IDENTITY CASCADE
  `;
}

export async function createClientWithAddress(
  o: {
    email?: string;
    lastName?: string;
    country?: string;
    city?: string;
    postalCode?: string;
    createdAt?: Date;
    deletedAt?: Date | null;
  } = {},
) {
  const n = next();
  const location = await prisma.postal_location.upsert({
    where: {
      country_postal_code: { country: o.country ?? 'Ukraine', postal_code: o.postalCode ?? '01001' },
    },
    update: {},
    create: { country: o.country ?? 'Ukraine', city: o.city ?? 'Kyiv', postal_code: o.postalCode ?? '01001' },
  });
  const client = await prisma.client.create({
    data: {
      client_name: 'Test',
      last_name: o.lastName ?? `User${n}`,
      email: o.email ?? `user${n}@example.com`,
      phone_number: '+380501234567',
      created_at: o.createdAt,
      deleted_at: o.deletedAt ?? null,
      address: { create: { street: `Street ${n}`, location_id: location.location_id } },
    },
    include: { address: true },
  });
  return { client, address: client.address[0] };
}

export async function createCategory(name?: string) {
  const n = next();
  return prisma.category.create({ data: { category_name: name ?? `Category ${n}`, description: 'Test category' } });
}

export async function createProduct(
  o: {
    name?: string;
    price?: string;
    quantity?: number;
    stockStatus?: 'in_stock' | 'out_of_stock' | 'coming_soon';
    categoryId?: number;
  } = {},
) {
  const n = next();
  const categoryId = o.categoryId ?? (await createCategory()).category_id;
  const quantity = o.quantity ?? 10;
  return prisma.product.create({
    data: {
      product_name: o.name ?? `Product ${n}`,
      price: o.price ?? '100.00',
      quantity,
      description: 'Test product',
      stock_status: o.stockStatus ?? (quantity === 0 ? 'out_of_stock' : 'in_stock'),
      category_id: categoryId,
    },
  });
}

export async function createWorker(role: 'admin' | 'courier' | 'operator' | 'manager' = 'manager') {
  const n = next();
  return prisma.worker.create({
    data: {
      worker_role: role,
      first_name: `Worker${n}`,
      last_name: role,
      phone_number: `+38050${String(n).padStart(7, '0')}`,
    },
  });
}

export async function createCarrier(name?: string) {
  const n = next();
  return prisma.carrier.create({ data: { carrier_name: name ?? `Carrier ${n}` } });
}

/** Створює замовлення напряму через Prisma (без бізнес-логіки сервісів) — для підготовки даних. */
export async function createOrderDirect(o: {
  addressId: number;
  items: { productId: number; quantity: number; unitPrice: number }[];
  status?: 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
  date?: string;
  discount?: number;
  workerId?: number | null;
  payment?: { method: 'by_card' | 'online' | 'by_cash_on_delivery'; status: 'paid' | 'not_paid' };
}) {
  const discount = o.discount ?? 0;
  const lines = o.items.map((i) => ({ unitPriceCents: Math.round(i.unitPrice * 100), quantity: i.quantity }));
  const totals = calculateOrderTotals(lines, discount);
  return prisma.orders.create({
    data: {
      address_id: o.addressId,
      worker_id: o.workerId ?? null,
      status: o.status ?? 'confirmed',
      discount,
      order_date: new Date(o.date ?? '2026-01-15'),
      order_price: centsToDecimalString(totals.totalCents),
      order_item: {
        create: o.items.map((i) => ({
          product_id: i.productId,
          quantity: i.quantity,
          unit_price: centsToDecimalString(Math.round(i.unitPrice * 100)),
        })),
      },
      ...(o.payment && {
        payment: {
          create: {
            payment_method: o.payment.method,
            payment_status: o.payment.status,
            price: centsToDecimalString(totals.totalCents),
          },
        },
      }),
    },
    include: { order_item: true },
  });
}
