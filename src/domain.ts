/** Значення enum-типів БД у тому вигляді, в якому їх бачить Prisma Client. */

export const ORDER_STATUSES = [
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Статуси, в яких замовлення ще "в роботі". */
export const ACTIVE_ORDER_STATUSES: readonly OrderStatus[] = ['confirmed', 'processing', 'shipped'];

export const PAYMENT_METHODS = ['by_card', 'online', 'by_cash_on_delivery'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const STOCK_STATUSES = ['in_stock', 'out_of_stock', 'coming_soon'] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

export const SHIPMENT_STATUSES = ['processing', 'shipped', 'delivered', 'cancelled'] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];
