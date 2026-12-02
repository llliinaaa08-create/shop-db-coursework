import { inTransaction } from '../db';
import { ConflictError, NotFoundError } from '../errors';
import { parseId } from '../validators';

export async function deleteCancelledOrder(rawOrderId: unknown) {
  const orderId = parseId(rawOrderId, 'orderId');

  return inTransaction(async (tx) => {
    const order = await tx.orders.findUnique({
      where: { order_id: orderId },
      include: { payment: true },
    });
    if (!order) {
      throw new NotFoundError(`Замовлення ${orderId} не знайдено`);
    }
    if (order.status !== 'cancelled') {
      throw new ConflictError(`Видалити можна лише скасоване замовлення, а поточний статус — ${order.status}`);
    }
    if (order.payment.some((p) => p.payment_status === 'paid')) {
      throw new ConflictError('Замовлення має оплачені платежі — спершу потрібне повернення коштів');
    }

    // shipment і payment мають ON DELETE RESTRICT, тому видаляємо їх вручну, а order_item піде каскадом
    const orderItems = await tx.order_item.count({ where: { order_id: orderId } });
    const shipments = await tx.shipment.deleteMany({ where: { order_id: orderId } });
    const payments = await tx.payment.deleteMany({ where: { order_id: orderId } });
    await tx.orders.delete({ where: { order_id: orderId } });

    return {
      orderId,
      deleted: { orderItems, payments: payments.count, shipments: shipments.count },
    };
  });
}
