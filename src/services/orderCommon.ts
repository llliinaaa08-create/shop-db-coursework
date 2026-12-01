import type { Prisma } from '../../generated/prisma/client';

// Детальна вибірка замовлення разом із позиціями, оплатою та доставкою
export const ORDER_FULL_INCLUDE = {
  order_item: { include: { product: true }, orderBy: { order_item_id: 'asc' } },
  payment: { orderBy: { payment_id: 'asc' } },
  shipment: { orderBy: { shipment_id: 'asc' } },
  worker: true,
  address: { include: { postal_location: true, client: true } },
} satisfies Prisma.ordersInclude;
