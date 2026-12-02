/**
 * Аналітичний запит. Виконується через $queryRaw + Prisma.sql: значення `${...}` передаються серверу
 * окремими параметрами, а не вклеюються в текст запиту, тому SQL-ін'єкція неможлива.
 * У виручку не входять замовлення cancelled та refunded; виручка рахується за order_item.unit_price
 * (ціна на момент покупки) з урахуванням знижки замовлення. Гроші й відсотки повертаються як float8
 * лише для відображення (щоб у JSON не потрапляли BigInt/Decimal).
 */
import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../db';
import { parseNonNegativeNumber } from '../../validators';

export interface CustomerValueRow {
  client_id: number;
  client_full_name: string;
  is_deactivated: boolean;
  order_count: number;
  total_spent: number;
  avg_order_value: number;
  customer_lifetime_days: number;
  customer_tier: string;
  spend_rank: number;
}

/** Q3 (Дар'я). Цінність клієнтів і сегментація. CTE + CASE + RANK() OVER. */
export function customerLifetimeValue(
  vipThreshold: unknown = 100000,
  regularThreshold: unknown = 30000,
): Promise<CustomerValueRow[]> {
  const vip = parseNonNegativeNumber(vipThreshold, 'vipThreshold', 100000);
  const regular = parseNonNegativeNumber(regularThreshold, 'regularThreshold', 30000);
  return prisma.$queryRaw<CustomerValueRow[]>(Prisma.sql`
    WITH customer_stats AS (
      SELECT c.client_id,
             c.client_name || ' ' || c.last_name AS client_full_name,
             (c.deleted_at IS NOT NULL)          AS is_deactivated,
             COUNT(DISTINCT o.order_id)          AS order_count,
             SUM(oi.quantity * oi.unit_price * (100 - o.discount) / 100.0) AS total_spent,
             MIN(o.order_date)                   AS first_order,
             MAX(o.order_date)                   AS last_order
      FROM client c
      JOIN address a     ON a.client_id  = c.client_id
      JOIN orders o      ON o.address_id = a.address_id
      JOIN order_item oi ON oi.order_id  = o.order_id
      WHERE o.status NOT IN ('cancelled', 'refunded')
      GROUP BY c.client_id, c.client_name, c.last_name, c.deleted_at
    )
    SELECT client_id,
           client_full_name,
           is_deactivated,
           order_count::int                              AS order_count,
           ROUND(total_spent, 2)::float8                 AS total_spent,
           ROUND(total_spent / order_count, 2)::float8   AS avg_order_value,
           (last_order - first_order)::int               AS customer_lifetime_days,
           CASE WHEN total_spent >= ${vip}::numeric     THEN 'VIP'
                WHEN total_spent >= ${regular}::numeric THEN 'Regular'
                ELSE 'Occasional' END                    AS customer_tier,
           RANK() OVER (ORDER BY total_spent DESC)::int  AS spend_rank
    FROM customer_stats
    ORDER BY total_spent DESC, client_id
  `);
}
