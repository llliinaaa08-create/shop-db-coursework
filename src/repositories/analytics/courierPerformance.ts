/**
 * Аналітичний запит. Виконується через $queryRaw + Prisma.sql: значення `${...}` передаються серверу
 * окремими параметрами, а не вклеюються в текст запиту, тому SQL-ін'єкція неможлива.
 * У виручку не входять замовлення cancelled та refunded; виручка рахується за order_item.unit_price
 * (ціна на момент покупки) з урахуванням знижки замовлення. Гроші й відсотки повертаються як float8
 * лише для відображення (щоб у JSON не потрапляли BigInt/Decimal).
 */
import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../db';
import { parseId } from '../../validators';

export interface CourierPerformanceRow {
  worker_id: number;
  courier: string;
  shipments_total: number;
  delivered: number;
  in_progress: number;
  cancelled: number;
  delivered_pct: number;
  avg_days_to_ship: number | null;
  carriers_used: number;
  delivery_rank: number;
}

/** Q5 (Дар'я). Показники кур'єрів. 3 JOIN + агрегати з FILTER + RANK() OVER + HAVING. */
export function courierPerformance(minShipments: unknown = 1): Promise<CourierPerformanceRow[]> {
  const min = minShipments === undefined ? 1 : parseId(minShipments, 'minShipments');
  return prisma.$queryRaw<CourierPerformanceRow[]>(Prisma.sql`
    SELECT w.worker_id,
           w.first_name || ' ' || w.last_name                                       AS courier,
           COUNT(*)::int                                                            AS shipments_total,
           COUNT(*) FILTER (WHERE s.shipment_status = 'delivered')::int             AS delivered,
           COUNT(*) FILTER (WHERE s.shipment_status IN ('processing', 'shipped'))::int AS in_progress,
           COUNT(*) FILTER (WHERE s.shipment_status = 'cancelled')::int             AS cancelled,
           ROUND(100.0 * COUNT(*) FILTER (WHERE s.shipment_status = 'delivered') / COUNT(*), 1)::float8 AS delivered_pct,
           ROUND(AVG(s.shipping_date - o.order_date), 1)::float8                    AS avg_days_to_ship,
           COUNT(DISTINCT s.carrier_id)::int                                        AS carriers_used,
           RANK() OVER (ORDER BY COUNT(*) FILTER (WHERE s.shipment_status = 'delivered') DESC)::int AS delivery_rank
    FROM worker w
    JOIN shipment s ON s.worker_id = w.worker_id
    JOIN orders o   ON o.order_id  = s.order_id
    WHERE w.worker_role = 'courier'
    GROUP BY w.worker_id, w.first_name, w.last_name
    HAVING COUNT(*) >= ${min}::int
    ORDER BY delivery_rank, courier
  `);
}
