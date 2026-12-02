import { inTransaction } from '../db';
import { ConflictError, NotFoundError } from '../errors';
import { ACTIVE_ORDER_STATUSES } from '../domain';

/**
 * СЦЕНАРІЙ М'ЯКОГО ВИДАЛЕННЯ: деактивація облікового запису.
 *
 * Рядок не видаляється — проставляється deleted_at, тож історія замовлень
 * залишається для аналітики. Клієнта з незавершеними замовленнями деактивувати не можна.
 */
export async function deactivateClient(clientId: number) {
  return inTransaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { client_id: clientId } });
    if (!client) {
      throw new NotFoundError(`Клієнта ${clientId} не знайдено`);
    }
    if (client.deleted_at) {
      throw new ConflictError(`Клієнта ${clientId} уже деактивовано`);
    }

    const activeOrders = await tx.orders.count({
      where: { address: { client_id: clientId }, status: { in: [...ACTIVE_ORDER_STATUSES] } },
    });
    if (activeOrders > 0) {
      throw new ConflictError(`Неможливо деактивувати клієнта: є незавершені замовлення (${activeOrders})`);
    }

    return tx.client.update({
      where: { client_id: clientId },
      data: { deleted_at: new Date() },
    });
  });
}
