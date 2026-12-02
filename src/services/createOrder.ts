import { Prisma } from '../../generated/prisma/client';
import { inTransaction } from '../db';
import { ConflictError, InsufficientStockError, NotFoundError, ValidationError } from '../errors';
import { calculateOrderTotals, centsToDecimalString } from '../pricing';
import { validateCreateOrderInput } from '../validators';
import { ORDER_FULL_INCLUDE } from './orderCommon';
import { assertWorkerRole } from './shared';

interface LockedProduct {
  product_id: number;
  product_name: string;
  price_cents: number;
  quantity: number;
  stock_status: string;
}

// Створення замовлення в транзакції з блокуванням залишків товарів

export async function createOrder(rawInput: unknown) {
  const input = validateCreateOrderInput(rawInput);

  return inTransaction(async (tx) => {
    const address = await tx.address.findUnique({
      where: { address_id: input.addressId },
      include: { client: true },
    });
    if (!address) {
      throw new NotFoundError(`Адресу ${input.addressId} не знайдено`);
    }
    if (address.client_id !== input.clientId) {
      throw new ValidationError('Адреса доставки не належить цьому клієнту');
    }
    if (address.client.deleted_at) {
      throw new ConflictError('Обліковий запис клієнта деактивовано');
    }
    if (input.workerId !== null) {
      await assertWorkerRole(tx, input.workerId, ['manager']);
    }

    // Блокуємо рядки товарів за зростанням product_id, щоб уникнути deadlock і перепродажу
    const ids = input.items.map((i) => i.productId).sort((a, b) => a - b);
    const locked = await tx.$queryRaw<LockedProduct[]>(Prisma.sql`
      SELECT product_id,
             product_name,
             (price * 100)::float8 AS price_cents,
             quantity,
             stock_status::text AS stock_status
      FROM product
      WHERE product_id IN (${Prisma.join(ids)})
      ORDER BY product_id
      FOR UPDATE
    `);
    const byId = new Map(locked.map((p) => [p.product_id, p]));

    const missing = ids.filter((id) => !byId.has(id));
    if (missing.length > 0) {
      throw new NotFoundError(`Товари не знайдено: ${missing.join(', ')}`);
    }

    const shortages: { productId: number; productName: string; requested: number; available: number }[] = [];
    const lines = input.items.map((item) => {
      const product = byId.get(item.productId)!;
      if (product.stock_status === 'coming soon') {
        throw new ConflictError(`Товар "${product.product_name}" ще недоступний для замовлення`);
      }
      if (product.quantity < item.quantity) {
        shortages.push({
          productId: product.product_id,
          productName: product.product_name,
          requested: item.quantity,
          available: product.quantity,
        });
      }
      return {
        productId: product.product_id,
        quantity: item.quantity,
        unitPriceCents: Math.round(product.price_cents),
        stockLeft: product.quantity - item.quantity,
      };
    });
    if (shortages.length > 0) {
      throw new InsufficientStockError('Недостатньо товару на складі', shortages);
    }

    const totals = calculateOrderTotals(lines, input.discount);

    const order = await tx.orders.create({
      data: {
        address_id: input.addressId,
        worker_id: input.workerId,
        discount: input.discount,
        status: 'confirmed',
        order_price: centsToDecimalString(totals.totalCents),
        order_item: {
          create: lines.map((l) => ({
            product_id: l.productId,
            quantity: l.quantity,
            unit_price: centsToDecimalString(l.unitPriceCents),
          })),
        },
        payment: {
          create: {
            payment_method: input.paymentMethod,
            payment_status: 'not_paid',
            price: centsToDecimalString(totals.totalCents),
          },
        },
      },
    });

    for (const l of lines) {
      await tx.product.update({
        where: { product_id: l.productId },
        data: { quantity: l.stockLeft, ...(l.stockLeft === 0 ? { stock_status: 'out_of_stock' } : {}) },
      });
    }

    return tx.orders.findUniqueOrThrow({ where: { order_id: order.order_id }, include: ORDER_FULL_INCLUDE });
  });
}
