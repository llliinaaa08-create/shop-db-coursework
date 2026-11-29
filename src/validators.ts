import { ValidationError } from './errors';
import { ORDER_STATUSES, PAYMENT_METHODS, SHIPMENT_STATUSES, STOCK_STATUSES } from './domain';
import type { OrderStatus, PaymentMethod, ShipmentStatus, StockStatus } from './domain';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^\+?[0-9]{7,19}$/;
const PRICE_RE = /^\d{1,8}(\.\d{1,2})?$/;

const MAX_ITEMS_PER_ORDER = 50;
const MAX_QUANTITY_PER_ITEM = 1000;

function asRecord(raw: unknown, what: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ValidationError(`${what} має бути об'єктом`);
  }
  return raw as Record<string, unknown>;
}

function requireText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`Поле ${field} обов'язкове`);
  }
  const text = value.trim();
  if (text.length > maxLength) {
    throw new ValidationError(`Поле ${field} не може бути довшим за ${maxLength} символів`);
  }
  return text;
}

/** Приймає число або рядок з числом (query-параметри приходять рядками). */
export function parseId(value: unknown, field = 'id'): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) {
    throw new ValidationError(`${field} має бути додатним цілим числом`);
  }
  return n;
}

export function validateEmail(value: unknown): string {
  const email = requireText(value, 'email', 255).toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw new ValidationError('Некоректний формат email');
  }
  return email;
}

export function validatePhone(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !PHONE_RE.test(value.trim())) {
    throw new ValidationError('Телефон має містити від 7 до 19 цифр (допускається ведучий +)');
  }
  return value.trim();
}

/** Ціна: число або рядок, не більше двох знаків після коми, > 0. Повертає копійки. */
export function parsePriceToCents(value: unknown, field = 'price'): number {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !PRICE_RE.test(text.trim())) {
    throw new ValidationError(`Поле ${field} має бути числом не більше ніж з двома знаками після коми`);
  }
  const cents = Math.round(Number(text) * 100);
  if (cents <= 0) {
    throw new ValidationError(`Поле ${field} має бути більшим за нуль`);
  }
  return cents;
}

function parseEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`Поле ${field} має бути одним із: ${allowed.join(', ')}`);
  }
  return value as T;
}

export const parseOrderStatus = (v: unknown): OrderStatus => parseEnum(v, ORDER_STATUSES, 'status');
export const parseStockStatus = (v: unknown): StockStatus => parseEnum(v, STOCK_STATUSES, 'stockStatus');
export const parseShipmentStatus = (v: unknown): ShipmentStatus =>
  parseEnum(v, SHIPMENT_STATUSES, 'shipmentStatus');
export const parsePaymentMethod = (v: unknown): PaymentMethod => parseEnum(v, PAYMENT_METHODS, 'paymentMethod');

export interface Pagination {
  page: number;
  pageSize: number;
  offset: number;
}

export function validatePagination(input: { page?: unknown; pageSize?: unknown } = {}): Pagination {
  const page = input.page === undefined ? 1 : parseId(input.page, 'page');
  const pageSize = input.pageSize === undefined ? 20 : parseId(input.pageSize, 'pageSize');
  if (pageSize > 100) {
    throw new ValidationError('pageSize не може перевищувати 100');
  }
  return { page, pageSize, offset: (page - 1) * pageSize };
}

// ---------- реєстрація клієнта ----------

export interface RegisterClientInput {
  clientName: string;
  lastName: string;
  email: string;
  phone: string | null;
  address: { street: string; country: string; city: string; postalCode: string };
}

export function validateRegisterClientInput(raw: unknown): RegisterClientInput {
  const body = asRecord(raw, 'Тіло запиту');
  const address = asRecord(body.address, 'address');
  return {
    clientName: requireText(body.clientName, 'clientName', 32),
    lastName: requireText(body.lastName, 'lastName', 32),
    email: validateEmail(body.email),
    phone: validatePhone(body.phone),
    address: {
      street: requireText(address.street, 'address.street', 64),
      country: requireText(address.country, 'address.country', 32),
      city: requireText(address.city, 'address.city', 32),
      postalCode: requireText(address.postalCode, 'address.postalCode', 32),
    },
  };
}

// ---------- створення замовлення ----------

export interface CreateOrderInput {
  clientId: number;
  addressId: number;
  workerId: number | null;
  discount: number;
  paymentMethod: PaymentMethod;
  items: { productId: number; quantity: number }[];
}

export function validateCreateOrderInput(raw: unknown): CreateOrderInput {
  const body = asRecord(raw, 'Тіло запиту');

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new ValidationError('Замовлення має містити хоча б одну позицію (items)');
  }
  if (body.items.length > MAX_ITEMS_PER_ORDER) {
    throw new ValidationError(`Замовлення не може містити більше ${MAX_ITEMS_PER_ORDER} позицій`);
  }

  const seen = new Set<number>();
  const items = body.items.map((rawItem, index) => {
    const item = asRecord(rawItem, `items[${index}]`);
    const productId = parseId(item.productId, `items[${index}].productId`);
    const quantity = parseId(item.quantity, `items[${index}].quantity`);
    if (quantity > MAX_QUANTITY_PER_ITEM) {
      throw new ValidationError(`items[${index}].quantity не може перевищувати ${MAX_QUANTITY_PER_ITEM}`);
    }
    if (seen.has(productId)) {
      throw new ValidationError(`Товар ${productId} вказано в замовленні більше одного разу`);
    }
    seen.add(productId);
    return { productId, quantity };
  });

  const discount = body.discount === undefined ? 0 : body.discount;
  if (typeof discount !== 'number' || !Number.isInteger(discount) || discount < 0 || discount > 100) {
    throw new ValidationError('discount має бути цілим числом від 0 до 100');
  }

  return {
    clientId: parseId(body.clientId, 'clientId'),
    addressId: parseId(body.addressId, 'addressId'),
    workerId: body.workerId === undefined || body.workerId === null ? null : parseId(body.workerId, 'workerId'),
    discount,
    paymentMethod: parsePaymentMethod(body.paymentMethod),
    items,
  };
}

// ---------- допоміжні парсери для query-параметрів ----------

export function optionalId(value: unknown, field: string): number | undefined {
  return value === undefined || value === '' ? undefined : parseId(value, field);
}

export function optionalText(value: unknown, field: string, maxLength = 100): string | undefined {
  if (value === undefined || value === '') return undefined;
  return requireText(value, field, maxLength);
}

/** Невід'ємне число (поріг, ліміт). Якщо значення не передано — повертає defaultValue. */
export function parseNonNegativeNumber(value: unknown, field: string, defaultValue: number): number {
  if (value === undefined || value === '') return defaultValue;
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) {
    throw new ValidationError(`${field} має бути невід'ємним числом`);
  }
  return n;
}

export function optionalDate(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === '') return undefined;
  const date = typeof value === 'string' ? new Date(value) : null;
  if (date === null || Number.isNaN(date.getTime())) {
    throw new ValidationError(`${field} має бути датою у форматі ISO (наприклад, 2026-06-01)`);
  }
  return date;
}
