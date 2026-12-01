import { Prisma } from '../../generated/prisma/client';
import { inTransaction } from '../db';
import type { Tx } from '../db';
import { ConcurrentModificationError, NotFoundError, ValidationError } from '../errors';
import type { OrderStatus } from '../domain';
import { assertTransition } from '../orderStateMachine';
import { parseId, parseOrderStatus } from '../validators';
import { ORDER_FULL_INCLUDE } from './orderCommon';
import { assertWorkerRole } from './shared';

export interface ChangeStatusInput {
  orderId: unknown;
  newStatus: unknown;
  workerId?: unknown;
  expectedVersion?: unknown;
}

// Зміна статусу замовлення з перевіркою версії (optimistic locking) та оновленням пов'язаних сутностей
export async function changeOrderStatus(input: ChangeStatusInput) {
  const orderId = parseId(input.orderId, 'orderId');
  const newStatus = parseOrderStatus(input.newStatus);
  const workerId = input.workerId === undefined || input.workerId === null ? null : parseId(input.workerId, 'workerId');
  const expectedVersion =
    input.expectedVersion === undefined || input.expectedVersion === null
      ? null
      : Number(input.expectedVersion);
  if (expectedVersion !== null && (!Number.isInteger(expectedVersion) || expectedVersion < 0)) {
    throw new ValidationError('expectedVersion має бути невід\'ємним цілим числом');
  }

  return inTransaction(async (tx) => {
    const order = await tx.orders.findUnique({ where: { order_id: orderId }, include: { order_item: true } });
    if (!order) {
      throw new NotFoundError(`Замовлення ${orderId} не знайдено`);
    }
    if (expectedVersion !== null && expectedVersion !== order.version) {
      throw new ConcurrentModificationError(
        `Замовлення ${orderId} уже змінено (версія ${order.version}, очікувалась ${expectedVersion})`,
      );
    }

    assertTransition(order.status, newStatus);

    let managerId = order.worker_id;
    if (newStatus === 'processing') {
      const candidate = workerId ?? order.worker_id;
      if (candidate === null) {
        throw new ValidationError('Для переведення в processing потрібно вказати менеджера (workerId)');
      }
      await assertWorkerRole(tx, candidate, ['manager']);
      managerId = candidate;
    }

    const { count } = await tx.orders.updateMany({
      where: { order_id: orderId, version: order.version, status: order.status },
      data: { status: newStatus, worker_id: managerId, version: { increment: 1 } },
    });
    if (count === 0) {
      throw new ConcurrentModificationError(`Замовлення ${orderId} було змінено паралельним запитом`);
    }

    await applyStatusSideEffects(tx, orderId, newStatus, order.order_item);

    return tx.orders.findUniqueOrThrow({ where: { order_id: orderId }, include: ORDER_FULL_INCLUDE });
  });
}

async function applyStatusSideEffects(
  tx: Tx,
  orderId: number,
  newStatus: OrderStatus,
  items: { product_id: number; quantity: number }[],
) {
  switch (newStatus) {
    case 'shipped':
      await tx.shipment.updateMany({
        where: { order_id: orderId, shipment_status: 'processing' },
        data: { shipment_status: 'shipped', shipping_date: new Date() },
      });
      break;

    case 'delivered':
      await tx.shipment.updateMany({
        where: { order_id: orderId, shipment_status: 'shipped' },
        data: { shipment_status: 'delivered' },
      });
      await tx.payment.updateMany({
        where: { order_id: orderId, payment_method: 'by_cash_on_delivery', payment_status: 'not_paid' },
        data: { payment_status: 'paid', payment_date: new Date() },
      });
      break;

    case 'cancelled':
      await restockItems(tx, items);
      await tx.shipment.updateMany({
        where: { order_id: orderId, shipment_status: 'processing' },
        data: { shipment_status: 'cancelled' },
      });
      break;

    default:
      break;
  }
}

// Повертаємо товари зі скасованого замовлення назад на склад
async function restockItems(tx: Tx, items: { product_id: number; quantity: number }[]) {
  if (items.length === 0) return;
  const ids = items.map((i) => i.product_id).sort((a, b) => a - b);

  // Блокуємо в тому ж порядку product_id, що і в createOrder
  await tx.$queryRaw`
    SELECT product_id FROM product
    WHERE product_id IN (${Prisma.join(ids)})
    ORDER BY product_id
    FOR UPDATE
  `;

  for (const item of items) {
    await tx.product.update({
      where: { product_id: item.product_id },
      data: { quantity: { increment: item.quantity } },
    });
  }

  await tx.product.updateMany({
    where: { product_id: { in: ids }, stock_status: 'out_of_stock', quantity: { gt: 0 } },
    data: { stock_status: 'in_stock' },
  });
}