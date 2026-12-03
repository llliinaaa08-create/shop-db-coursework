import { prisma } from '../db';
import { optionalId, optionalText, parseShipmentStatus, validatePagination } from '../validators';

/**
 * ПРОСТИЙ SELECT №4: відправлення з перевізником, кур'єром і замовленням.
 * Фільтри за статусом, назвою перевізника та кур'єром (фільтр по зв'язаній таблиці).
 */
export async function listShipments(query: Record<string, unknown> = {}) {
  const { page, pageSize, offset } = validatePagination(query);
  const status = query.status ? parseShipmentStatus(query.status) : undefined;
  const carrierName = optionalText(query.carrier, 'carrier', 64);
  const courierId = optionalId(query.courierId, 'courierId');

  const where = {
    ...(status && { shipment_status: status }),
    ...(courierId !== undefined && { worker_id: courierId }),
    ...(carrierName && { carrier: { carrier_name: carrierName } }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.shipment.findMany({
      where,
      orderBy: [{ shipping_date: { sort: 'desc', nulls: 'last' } }, { shipment_id: 'desc' }],
      skip: offset,
      take: pageSize,
      include: {
        carrier: true,
        worker: { select: { worker_id: true, first_name: true, last_name: true } },
        orders: { select: { order_id: true, order_date: true, status: true } },
      },
    }),
    prisma.shipment.count({ where }),
  ]);

  return { items, total, page, pageSize };
}
